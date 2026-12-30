/**
 * dsfinv-k.controller.ts — the audit export endpoint.
 *
 * One route, deliberately: GET /v1/dsfinv-k/export?branchId=&from=&to=
 * returns the ZIP the auditor gets. It is RBAC-restricted, and every call is
 * audited with who/what/period — the privacy design recorded in
 * docs/DSGVO-TOMS.md § 6 ("nicht öffentlich, gestreamt, protokolliert").
 *
 * Licence: AGPL-3.0-only (same as TellerKlar)
 */

import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  InternalServerErrorException,
  Logger,
  Param,
  Post,
  Put,
  Query,
  Res,
} from '@nestjs/common';
import { z } from 'zod';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import archiver from 'archiver';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import type { SessionUser } from '@tellerklar-restaurant/types';
import { AuditService } from '../../audit/audit.service';
import { Auth } from '../../common/decorators/auth.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { BranchAccessService } from '../../common/services/branch-access.service';
import { DsfinvKService } from './dsfinv-k.service';
import { withDatasetComment } from './dsfinv-k.build';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Register master data. The serial is only accepted on create — it is the
 * Z_KASSE_ID that receipts already reference, so editing it would rewrite
 * history. An ISO-4217 currency is enforced because the column is 3 characters
 * wide in the export and a wrong value fails the auditor's import.
 */
const registerSchema = z.object({
  serial: z.string().min(1).max(70).optional(),
  name: z.string().max(60).nullable().optional(),
  brand: z.string().max(50).nullable().optional(),
  model: z.string().max(50).nullable().optional(),
  swBrand: z.string().max(50).nullable().optional(),
  swVersion: z.string().max(50).nullable().optional(),
  baseCurrency: z
    .string()
    .regex(/^[A-Za-z]{3}$/, 'baseCurrency must be a 3-letter ISO code')
    .optional(),
  isDefault: z.boolean().optional(),
});

/**
 * The two description files the format requires, read once on first use.
 *
 * Read lazily and with a clear error: a deployment whose build step forgot to
 * copy the assets should fail this ONE endpoint, not refuse to boot the whole
 * API (which is what a top-level readFileSync would do).
 */
let assets: { indexXml: Buffer; dtd: Buffer } | null = null;

/**
 * Candidate directories for the schema assets.
 *
 * The compiled layout is not guaranteed: nest-cli copies assets to a directory
 * relative to the build root, while the controller may be emitted one level
 * deeper (dist/src/…) whenever a tsconfig at the repo root is in play. Reading
 * only `__dirname/schema` worked in tests and failed in the production build —
 * so try the sibling first and the source-relative path second, and report
 * every path tried when none exists.
 */
function assetCandidates(): string[] {
  return [
    join(__dirname, 'schema'),
    join(__dirname, '..', '..', '..', 'modules', 'dsfinv-k', 'schema'),
  ];
}

function loadAssets(): { indexXml: Buffer; dtd: Buffer } {
  if (assets) return assets;
  const tried: string[] = [];
  for (const dir of assetCandidates()) {
    try {
      assets = {
        indexXml: readFileSync(join(dir, 'index.xml')),
        dtd: readFileSync(join(dir, 'gdpdu-01-09-2004.dtd')),
      };
      return assets;
    } catch {
      tried.push(dir);
    }
  }
  throw new InternalServerErrorException(
    `DSFinV-K schema assets are missing from the deployment. Tried: ${tried.join(', ')}`,
  );
}

@ApiTags('dsfinv-k')
@Controller('v1/dsfinv-k')
export class DsfinvKController {
  private readonly logger = new Logger(DsfinvKController.name);

  constructor(
    private readonly service: DsfinvKService,
    private readonly branchAccess: BranchAccessService,
    private readonly audit: AuditService,
  ) {}

  /**
   * DSFinV-K export of one branch over a period.
   *
   * Requires `accounting.manage` AND `data.export`: this is the most sensitive
   * export the system has (every receipt plus TSE signatures), so it takes the
   * accountant's whole bundle rather than a single reporting permission.
   */
  @Auth('accounting.manage', 'data.export')
  @Get('export')
  @ApiOperation({
    summary:
      'DSFinV-K-Export (Betriebsprüfung): ZIP mit 20 CSV, index.xml und DTD für einen Zeitraum',
  })
  @ApiQuery({ name: 'branchId', required: true })
  @ApiQuery({ name: 'from', required: true, example: '2026-01-01' })
  @ApiQuery({ name: 'to', required: true, example: '2026-12-31' })
  @ApiQuery({ name: 'registerId', required: false })
  async export(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Query('from') from: string,
    @Query('to') to: string,
    @Query('registerId') registerId: string | undefined,
    @Res() res: Response,
  ) {
    if (!DAY.test(from ?? '') || !DAY.test(to ?? '')) {
      throw new BadRequestException(
        'from and to must be dates in YYYY-MM-DD format',
      );
    }
    if (to < from)
      throw new BadRequestException('"to" cannot be before "from"');
    await this.branchAccess.assertAccess(user.restaurantId, branchId);

    const files = loadAssets();

    // Resolve the whole plan before the first byte goes out: an export that
    // starts streaming and then fails halfway leaves the browser with a
    // corrupt ZIP and no error to show.
    const plan = await this.service.planPeriod(
      user.restaurantId,
      branchId,
      from,
      to,
      registerId,
    );

    // Audit BEFORE streaming, so the record exists even if the client drops
    // the connection midway — an interrupted export is still an export.
    await this.audit.record({
      userId: user.id,
      action: 'dsfinv_k.exported',
      entity: 'Branch',
      entityId: branchId,
      metadata: {
        from,
        to,
        register: plan.context.register.serial,
        closings: plan.closings.length,
        skippedPending: plan.skipped.pending,
        skippedWithoutRegister: plan.skipped.legacyWithoutRegister,
      },
    });

    const filename = `DSFinV-K_${plan.context.register.serial}_${from}_${to}.zip`;
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="${filename.replace(/[^\w.-]/g, '_')}"`,
    );

    const archive = archiver('zip', { zlib: { level: 9 } });
    archive.on('error', (err) => {
      this.logger.error(`DSFinV-K export stream failed: ${err.message}`);
      res.destroy(err);
    });
    res.on('close', () => {
      // Client gave up: stop producing rows for a ZIP nobody will receive.
      if (!res.writableEnded) archive.abort();
    });
    archive.pipe(res);

    // C1: say in the dataset header what the export left out. The table set is
    // fixed by index.xml, so a skip cannot get a file of its own; silence here
    // reads to an auditor as an omission.
    const indexXml = withDatasetComment(
      files.indexXml.toString('utf8'),
      plan.datasetNote,
    );
    archive.append(indexXml, { name: 'index.xml' });
    archive.append(files.dtd, { name: 'gdpdu-01-09-2004.dtd' });

    for (const file of this.service.filesOf(plan)) {
      // Each file is a lazy chunk stream, so memory stays flat: planPeriod
      // already holds the period, and the generator only formats it.
      archive.append(Readable.from(file.chunks, { objectMode: false }), {
        name: file.name,
      });
    }

    await archive.finalize();
  }

  // ─── Cash registers ────────────────────────────────────────────────────────

  /** The branch's registers, with how many receipts each already signed. */
  @Auth('settings.manage')
  @Get('registers')
  @ApiQuery({ name: 'branchId', required: true })
  @ApiOperation({
    summary:
      'Kassen (Z_KASSE_ID) dieser Filiale — Pflichtdaten für den DSFinV-K-Export',
  })
  async registers(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    return this.service.listRegisters(user.restaurantId, branchId);
  }

  @Auth('settings.manage')
  @Post('registers')
  @ApiQuery({ name: 'branchId', required: true })
  @ApiOperation({ summary: 'Kasse anlegen (Seriennummer = Z_KASSE_ID)' })
  async createRegister(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        'Ungültige Kassen-Daten: ' +
          parsed.error.issues.map((i) => i.path.join('.')).join(', '),
      );
    }
    if (!parsed.data.serial?.trim()) {
      throw new BadRequestException('serial (Z_KASSE_ID) is required');
    }
    const created = await this.service.createRegister(
      user.restaurantId,
      branchId,
      parsed.data,
    );
    await this.audit.record({
      userId: user.id,
      action: 'dsfinv_k.register_created',
      entity: 'CashRegister',
      entityId: created.id,
      metadata: { branchId, serial: created.serial },
    });
    return created;
  }

  @Auth('settings.manage')
  @Put('registers/:registerId')
  @ApiQuery({ name: 'branchId', required: true })
  @ApiOperation({
    summary: 'Kassen-Stammdaten bearbeiten (Seriennummer bleibt fest)',
  })
  async updateRegister(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('registerId') registerId: string,
    @Body() body: unknown,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        'Ungültige Kassen-Daten: ' +
          parsed.error.issues.map((i) => i.path.join('.')).join(', '),
      );
    }
    // A serial in the body is refused, not silently ignored: a client that
    // edits it believes it renamed the Kasse.
    if (parsed.data.serial !== undefined) {
      throw new BadRequestException(
        'The register serial (Z_KASSE_ID) cannot be changed — receipts already reference it.',
      );
    }
    const updated = await this.service.updateRegister(
      user.restaurantId,
      branchId,
      registerId,
      parsed.data,
    );
    await this.audit.record({
      userId: user.id,
      action: 'dsfinv_k.register_updated',
      entity: 'CashRegister',
      entityId: registerId,
      metadata: { branchId },
    });
    return updated;
  }

  @Auth('settings.manage')
  @Delete('registers/:registerId')
  @ApiQuery({ name: 'branchId', required: true })
  @ApiOperation({ summary: 'Kasse löschen (nur ohne Fiskalbelege)' })
  async deleteRegister(
    @CurrentUser() user: SessionUser,
    @Query('branchId') branchId: string,
    @Param('registerId') registerId: string,
  ) {
    await this.branchAccess.assertAccess(user.restaurantId, branchId);
    const result = await this.service.deleteRegister(
      user.restaurantId,
      branchId,
      registerId,
    );
    await this.audit.record({
      userId: user.id,
      action: 'dsfinv_k.register_deleted',
      entity: 'CashRegister',
      entityId: registerId,
      metadata: { branchId },
    });
    return result;
  }
}
