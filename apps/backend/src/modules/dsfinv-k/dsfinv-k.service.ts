/**
 * dsfinv-k.service.ts — loads the data of a period and streams the export.
 *
 * This layer only fetches and assembles; every formatting and grouping rule
 * lives in dsfinv-k.build.ts / .format.ts, where it is testable without a
 * database. What happens here is the part that needs the schema: which branch,
 * which register, which closings, and which receipts belong to them.
 *
 * Licence: AGPL-3.0-only (same as TellerKlar)
 */

import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { zonedRange } from '../../common/time';
import { BranchTimeService } from '../../common/services/branch-time.service';
import {
  buildProcessData,
  type ExportClosing,
  type ExportContext,
  type ExportReceipt,
  type ExportTseMaster,
} from './dsfinv-k.build';
import { mapReceipt, type OrderRow } from './dsfinv-k.map';
import { DSFINV_FILES } from './dsfinv-k.schema';
import { renderFileChunks } from './dsfinv-k.build';
import { formatLocalDate } from './dsfinv-k.format';

/** A closing with everything the export needs, already resolved. */
export interface ClosingPayload {
  closing: ExportClosing;
  /** The local business day, as YYYY-MM-DD. */
  businessDate: string;
}

/** The editable master data of a register (serial is immutable after create). */
export interface RegisterInput {
  serial?: string;
  name?: string | null;
  brand?: string | null;
  model?: string | null;
  swBrand?: string | null;
  swVersion?: string | null;
  baseCurrency?: string;
  isDefault?: boolean;
}

export interface ExportPlan {
  context: ExportContext;
  closings: ExportClosing[];
  /** Receipts skipped because they were never signed, by reason. */
  skipped: { pending: number; legacyWithoutRegister: number };
  /**
   * Human-readable note for the dataset header: what was left out and why.
   * Empty when the export is complete. The ZIP's tables are fixed by index.xml,
   * so a skip is stated here rather than in a file of its own.
   */
  datasetNote: string;
}

@Injectable()
export class DsfinvKService {
  private readonly logger = new Logger(DsfinvKService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly time: BranchTimeService,
  ) {}

  /**
   * Resolve everything an export of `branchId` over [from, to] needs.
   *
   * Throws NotFound for a register that is not the branch's, and BadRequest
   * for a period without a single closing: DSFinV-K groups by Kassenabschluss,
   * so an export of a period that was never closed has nothing to attach to.
   * Saying that plainly is better than shipping twenty empty files the auditor
   * cannot use.
   */
  async planPeriod(
    restaurantId: string,
    branchId: string,
    from: string,
    to: string,
    registerId?: string,
  ): Promise<ExportPlan> {
    const tz = await this.time.tzForBranch(branchId);

    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: {
        id: true,
        name: true,
        address: true,
        invoiceStreet: true,
        invoiceCity: true,
        invoiceZip: true,
        invoiceVatId: true,
        taxId: true,
        taxNumber: true,
        country: true,
        restaurant: { select: { name: true, legalName: true } },
        cashRegisters: {
          select: {
            id: true,
            serial: true,
            name: true,
            brand: true,
            model: true,
            swBrand: true,
            swVersion: true,
            baseCurrency: true,
            isDefault: true,
          },
        },
      },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    if (branch.cashRegisters.length === 0) {
      throw new BadRequestException(
        'This branch has no cash register (Kasse) yet. DSFinV-K keys every row on Z_KASSE_ID, ' +
          'the serial the register is registered under at the TSE — create one in Settings → fiskaltrust first.',
      );
    }
    // The register legacy rows are attributed to. Resolved once, and used both
    // to pick the export register and to decide whether this export may claim
    // the unattributed rows (see the query below).
    const defaultRegister =
      branch.cashRegisters.find((r) => r.isDefault) ?? branch.cashRegisters[0];
    const register = registerId
      ? branch.cashRegisters.find((r) => r.id === registerId)
      : defaultRegister;
    if (!register) {
      throw new NotFoundException('Cash register not found in this branch');
    }

    // Closings of the period. A closing is the export's unit, so the period is
    // read as closings and not as a raw timestamp range.
    const closings = await this.prisma.cashClosing.findMany({
      where: {
        branchId,
        businessDate: {
          gte: new Date(`${from}T00:00:00.000Z`),
          lte: new Date(`${to}T00:00:00.000Z`),
        },
      },
      orderBy: [{ businessDate: 'asc' }, { id: 'asc' }],
      select: { id: true, businessDate: true, createdAt: true },
    });
    if (closings.length === 0) {
      throw new BadRequestException(
        `No cash closing (Kassenabschluss) between ${from} and ${to}. ` +
          'DSFinV-K groups every row by closing day — close the day first, then export.',
      );
    }

    // Collected while the receipts are read: the TSE rows are built from the
    // serials that actually signed, so tse.csv and transactions_tse.csv join
    // on the same device. See tseMasterList().
    const signedSerials = new Set<string>();

    const context: ExportContext = {
      register: {
        serial: register.serial,
        name: register.name,
        brand: register.brand,
        model: register.model,
        swBrand: register.swBrand,
        swVersion: register.swVersion,
        baseCurrency: register.baseCurrency,
        // Filled after the receipts are read: the declared TSEs are derived
        // from the serials that actually signed (see tseMasterList).
        tseList: [],
      },
      company: {
        name: branch.restaurant.legalName ?? branch.restaurant.name,
        street: branch.invoiceStreet ?? branch.address,
        zip: branch.invoiceZip,
        city: branch.invoiceCity,
        country: branch.country === 'DE' ? 'DEU' : branch.country,
        // STNR and USTID are two different numbers in the export; taxNumber is
        // the Steuernummer, invoiceVatId the USt-IdNr.
        taxNumber: branch.taxNumber ?? branch.taxId,
        vatId: branch.invoiceVatId,
      },
      location: {
        name: branch.name,
        street: branch.invoiceStreet ?? branch.address,
        zip: branch.invoiceZip,
        city: branch.invoiceCity,
        country: branch.country === 'DE' ? 'DEU' : branch.country,
        vatId: branch.invoiceVatId,
      },
      timezone: tz,
    };

    // Z_NR: the closing's ordinal in the branch's own closing history. Derived
    // rather than stored, because CashClosing has no sequence column — stable
    // against later closings, but a backdated closing inserted later would
    // shift the numbers of the ones after it (see the module README).
    const earlier = await this.prisma.cashClosing.count({
      where: {
        branchId,
        OR: [
          { businessDate: { lt: closings[0].businessDate } },
          {
            businessDate: closings[0].businessDate,
            id: { lt: closings[0].id },
          },
        ],
      },
    });

    let skippedPending = 0;
    let skippedLegacy = 0;
    const payloads: ExportClosing[] = [];

    for (const [index, closing] of closings.entries()) {
      const day = closing.businessDate.toISOString().slice(0, 10);
      const range = zonedRange(day, day, tz);

      const rows = await this.prisma.ftReceipt.findMany({
        where: {
          branchId,
          cbReceiptMoment: range,
          // A receipt belongs to the register that signed it. Rows written
          // before cash registers existed carry no id; they are attributed to
          // the branch's DEFAULT register only, so a migration does not
          // silently lose them. They must not follow every register: reading
          // them per register exported the same receipts and turnover under
          // each Z_KASSE_ID, double-reporting the branch's fiscal volume.
          ...(register.id === defaultRegister.id
            ? {
                OR: [{ cashRegisterId: register.id }, { cashRegisterId: null }],
              }
            : { cashRegisterId: register.id }),
        },
        orderBy: [{ cbReceiptMoment: 'asc' }, { id: 'asc' }],
      });

      const legacy = rows.filter((r) => r.cashRegisterId === null).length;
      if (legacy > 0) skippedLegacy += legacy;

      const orderIds = [...new Set(rows.map((r) => r.orderId))];
      const orders = await this.prisma.order.findMany({
        where: { id: { in: orderIds } },
        select: {
          id: true,
          type: true,
          createdById: true,
          createdBy: { select: { name: true } },
          billedAt: true,
        },
      });
      const orderById = new Map<string, OrderRow>(
        orders.map((o) => [
          o.id,
          {
            id: o.id,
            type: o.type,
            createdById: o.createdById,
            createdByName: o.createdBy?.name ?? null,
            billedAt: o.billedAt,
          },
        ]),
      );

      const articleNumbers = await this.articleNumbersFor(orderIds);

      // The original receipt of a refund may live in an earlier closing, so it
      // is resolved from the whole branch history, not from this day.
      const refundOriginals = await this.refundOriginals(rows, branchId, tz);

      const receipts: ExportReceipt[] = [];
      for (const row of rows) {
        const mapped = mapReceipt(row, orderById.get(row.orderId), {
          timezone: tz,
          registerSerial: register.serial,
          articleNumbers,
          original: refundOriginals.get(row.id) ?? null,
        });
        if (!mapped) {
          skippedPending += 1;
          continue;
        }
        // TSE_VORGANGSDATEN is derived from the signed items; the stored row
        // predates this column, so it is built here rather than read.
        if (mapped.tse) {
          mapped.tse.processData = buildProcessData(mapped);
          // Remember the device that signed, so tse.csv declares exactly the
          // TSEs its own transactions_tse rows point at.
          signedSerials.add(mapped.tse.serial);
        }
        receipts.push(mapped);
      }

      payloads.push({
        zNr: earlier + index + 1,
        createdAt: closing.createdAt,
        businessDate: closing.businessDate,
        receipts,
      });
    }

    if (skippedLegacy > 0) {
      this.logger.warn(
        `DSFinV-K ${branchId}: ${skippedLegacy} receipt(s) carry no cash register and were ` +
          `attributed to ${register.serial}`,
      );
    }
    if (skippedPending > 0) {
      this.logger.log(
        `DSFinV-K ${branchId}: ${skippedPending} unsigned receipt(s) left out (PENDING/SIGNING)`,
      );
    }

    // A fiscal export that silently omits rows reads as an omission. State the
    // gap in the dataset header, where the auditor will actually see it.
    const noteParts: string[] = [];
    if (skippedPending > 0) {
      noteParts.push(
        `${skippedPending} Beleg(e) ohne TSE-Signatur (PENDING/SIGNING) nicht enthalten`,
      );
    }
    if (skippedLegacy > 0) {
      noteParts.push(
        `${skippedLegacy} Beleg(e) ohne Kassen-Zuordnung dem Standard-Register ${register.serial} zugeordnet`,
      );
    }

    // C4: one Stamm_TSE row per device that signed in this period. Declaring
    // the fiskaltrust CashBox id here instead left every transaction pointing at
    // a master row naming a different device.
    context.register.tseList = this.tseMasterList(signedSerials);

    return {
      context,
      closings: payloads,
      skipped: {
        pending: skippedPending,
        legacyWithoutRegister: skippedLegacy,
      },
      datasetNote: noteParts.join('; '),
    };
  }

  // ─── Cash registers (Kassen) ───────────────────────────────────────────────
  //
  // Master data for the export. Without a register the export cannot run at
  // all (Z_KASSE_ID is mandatory on every row), so this is the one thing an
  // operator must be able to configure before the first export.

  listRegisters(restaurantId: string, branchId: string) {
    return this.prisma.branch
      .findFirst({
        where: { id: branchId, restaurantId },
        select: {
          cashRegisters: {
            orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
            select: {
              id: true,
              serial: true,
              name: true,
              brand: true,
              model: true,
              swBrand: true,
              swVersion: true,
              baseCurrency: true,
              isDefault: true,
              _count: { select: { receipts: true } },
            },
          },
        },
      })
      .then((b) => {
        if (!b) throw new NotFoundException('Branch not found');
        return b.cashRegisters;
      });
  }

  /**
   * Create a register. The serial is what the TSE knows the device as, so a
   * duplicate inside the branch is refused by the unique index rather than
   * merged: two Kassen sharing a Z_KASSE_ID would make the export ambiguous.
   */
  async createRegister(
    restaurantId: string,
    branchId: string,
    dto: RegisterInput,
  ) {
    const branch = await this.prisma.branch.findFirst({
      where: { id: branchId, restaurantId },
      select: { id: true },
    });
    if (!branch) throw new NotFoundException('Branch not found');

    // serial is optional on the shared input type because an update must not
    // accept it; on create it is required and the controller checks it too.
    const serial = (dto.serial ?? '').trim();
    if (serial.length === 0) {
      throw new BadRequestException('serial (Z_KASSE_ID) is required');
    }
    const existing = await this.prisma.cashRegister.findUnique({
      where: { branchId_serial: { branchId, serial } },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException(
        `A register with serial "${serial}" already exists in this branch`,
      );
    }

    return this.prisma.$transaction(async (tx) => {
      // The first register becomes the default: a branch with exactly one
      // register should never need a second click to make it usable.
      const count = await tx.cashRegister.count({ where: { branchId } });
      const isDefault = dto.isDefault === true || count === 0;
      if (isDefault && count > 0) {
        await tx.cashRegister.updateMany({
          where: { branchId, isDefault: true },
          data: { isDefault: false },
        });
      }
      return tx.cashRegister.create({
        data: {
          branchId,
          serial,
          name: dto.name?.trim() || null,
          brand: dto.brand?.trim() || null,
          model: dto.model?.trim() || null,
          swBrand: dto.swBrand?.trim() || null,
          swVersion: dto.swVersion?.trim() || null,
          baseCurrency: dto.baseCurrency?.trim().toUpperCase() || 'EUR',
          isDefault,
        },
      });
    });
  }

  /**
   * Update a register. The serial is deliberately immutable: receipts already
   * point at this row, and changing the serial would silently rewrite which
   * Kasse past exports claim to be from.
   */
  async updateRegister(
    restaurantId: string,
    branchId: string,
    registerId: string,
    dto: RegisterInput,
  ) {
    const register = await this.prisma.cashRegister.findFirst({
      where: { id: registerId, branchId, branch: { restaurantId } },
      select: { id: true, branchId: true },
    });
    if (!register) throw new NotFoundException('Cash register not found');

    return this.prisma.$transaction(async (tx) => {
      if (dto.isDefault === true) {
        await tx.cashRegister.updateMany({
          where: { branchId, isDefault: true, id: { not: registerId } },
          data: { isDefault: false },
        });
      }
      return tx.cashRegister.update({
        where: { id: registerId },
        data: {
          ...(dto.name !== undefined ? { name: dto.name?.trim() || null } : {}),
          ...(dto.brand !== undefined
            ? { brand: dto.brand?.trim() || null }
            : {}),
          ...(dto.model !== undefined
            ? { model: dto.model?.trim() || null }
            : {}),
          ...(dto.swBrand !== undefined
            ? { swBrand: dto.swBrand?.trim() || null }
            : {}),
          ...(dto.swVersion !== undefined
            ? { swVersion: dto.swVersion?.trim() || null }
            : {}),
          ...(dto.baseCurrency !== undefined
            ? { baseCurrency: dto.baseCurrency.trim().toUpperCase() || 'EUR' }
            : {}),
          ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
        },
      });
    });
  }

  /**
   * Delete a register that never signed anything.
   *
   * A register with receipts cannot be deleted: the FK is SET NULL, so deleting
   * it would strip Z_KASSE_ID from fiscal records the auditor must be able to
   * attribute. Refusing with the count is the honest answer.
   */
  async deleteRegister(
    restaurantId: string,
    branchId: string,
    registerId: string,
  ): Promise<{ deleted: true }> {
    const register = await this.prisma.cashRegister.findFirst({
      where: { id: registerId, branchId, branch: { restaurantId } },
      select: {
        id: true,
        isDefault: true,
        _count: { select: { receipts: true } },
      },
    });
    if (!register) throw new NotFoundException('Cash register not found');
    if (register._count.receipts > 0) {
      throw new BadRequestException(
        `This register is referenced by ${register._count.receipts} fiscal receipt(s) and cannot be deleted — ` +
          'the audit trail must keep its Z_KASSE_ID. Deactivate it instead by adding a new default register.',
      );
    }
    await this.prisma.cashRegister.delete({ where: { id: registerId } });
    if (register.isDefault) {
      // Never leave a branch without a default: promote the oldest survivor.
      const next = await this.prisma.cashRegister.findFirst({
        where: { branchId },
        orderBy: { createdAt: 'asc' },
        select: { id: true },
      });
      if (next) {
        await this.prisma.cashRegister.update({
          where: { id: next.id },
          data: { isDefault: true },
        });
      }
    }
    return { deleted: true };
  }

  /** The files of an export, each streamed in chunks as the ZIP is written. */
  filesOf(
    plan: ExportPlan,
  ): Array<{ name: string; chunks: Generator<string> }> {
    return DSFINV_FILES.map((file) => ({
      name: file,
      chunks: renderFileChunks(plan.context, plan.closings, file, (w) =>
        this.logger.warn(`DSFinV-K ${w.file}/${w.column}: ${w.reason}`),
      ),
    }));
  }

  /**
   * The TSE master rows this export declares: one per serial the middleware
   * actually signed with in the period.
   *
   * The serial has to come from the receipts, not from the fiskaltrust CashBox
   * id. The CashBox id is a portal GUID, not a TSE serial, so declaring it in
   * tse.csv left every transactions_tse row pointing at a master record that
   * named a different device — the auditor's TSE_ID join resolved, the serial
   * did not match, and the receipt could not be traced to a certified TSE.
   *
   * `sandbox` is excluded for the same reason the mapper excludes it: it is a
   * placeholder, not a device. A period in which nothing was signed yields an
   * empty list, which is honest — and consistent, because the mapper emits no
   * TSE transaction in that case either.
   */
  private tseMasterList(serials: Iterable<string>): ExportTseMaster[] {
    const unique = [...new Set(serials)]
      .filter((s) => s && s !== 'sandbox')
      .sort();
    // TSE_ID is NUMERIC in index.xml; the ordinal is stable for a given period
    // because the list is sorted, and it is only ever used to join the two
    // tables of this one export.
    return unique.map((serial, i) => ({
      id: i + 1,
      serial,
      signatureAlgorithm: 'ecdsa-plain-SHA256',
      timeFormat: 'unixTime',
    }));
  }

  /**
   * Article numbers per article text, for ART_NR.
   *
   * The fiscal row stores only the description (a snapshot), so the SKU has to
   * come from the menu item behind the order lines. Matching on the snapshot
   * text is the only join the stored receipt still allows.
   */
  private async articleNumbersFor(
    orderIds: string[],
  ): Promise<Map<string, string | null>> {
    if (orderIds.length === 0) return new Map();
    const items = await this.prisma.orderItem.findMany({
      where: { orderId: { in: orderIds } },
      select: { nameSnapshot: true, menuItem: { select: { sku: true } } },
    });
    const map = new Map<string, string | null>();
    for (const it of items) {
      if (it.nameSnapshot && !map.has(it.nameSnapshot)) {
        map.set(it.nameSnapshot, it.menuItem?.sku ?? null);
      }
    }
    return map;
  }

  /**
   * The sale a refund reverses, for references.csv.
   *
   * A refund row stores originalReceiptId, but the export needs the referenced
   * receipt's BON_ID *and* the closing key it was filed under — which may be a
   * different day. Resolving it here keeps that join out of the pure mapper.
   */
  private async refundOriginals(
    rows: Array<{
      id: string;
      documentType: string;
      originalReceiptId: string | null;
    }>,
    branchId: string,
    tz: string,
  ): Promise<
    Map<string, { bonId: string; moment: Date; zKasseId: string; zNr: number }>
  > {
    const wanted = rows
      .filter((r) => r.documentType === 'REFUND' && r.originalReceiptId)
      .map((r) => r.originalReceiptId as string);
    const out = new Map<
      string,
      { bonId: string; moment: Date; zKasseId: string; zNr: number }
    >();
    if (wanted.length === 0) return out;

    const originals = await this.prisma.ftReceipt.findMany({
      where: { id: { in: wanted } },
      select: {
        id: true,
        cbReceiptMoment: true,
        cashRegister: { select: { serial: true } },
      },
    });
    const byId = new Map(originals.map((o) => [o.id, o]));

    for (const row of rows) {
      if (row.documentType !== 'REFUND' || !row.originalReceiptId) continue;
      const orig = byId.get(row.originalReceiptId);
      if (!orig) continue;
      // The business date of the original, in the BRANCH's timezone.
      // `toISOString()` is UTC: a sale at 00:30 local (22:30 UTC the day
      // before) resolved to the previous day, counted one closing too low, and
      // pointed the reference row at the wrong Z_NR — the correction then
      // claimed to reverse a receipt from a different Tagesabschluss.
      const day = formatLocalDate(orig.cbReceiptMoment, tz);
      // Z_NR of the closing the original fell into: same derived rule as above.
      // `businessDate` is a @db.Date column, so it is stored and compared at
      // UTC midnight for the *calendar* day — the local date string is the one
      // that matches it.
      const earlier = await this.prisma.cashClosing.count({
        where: {
          branchId,
          businessDate: { lt: new Date(`${day}T00:00:00.000Z`) },
        },
      });
      out.set(row.id, {
        bonId: orig.id,
        moment: orig.cbReceiptMoment,
        zKasseId: orig.cashRegister?.serial ?? '',
        zNr: earlier + 1,
      });
    }
    return out;
  }
}
