// Bill and settlement arithmetic, kept free of I/O so the exact figures a
// cashier sees, the printed bill and the checkout charge all come from one
// place and can be unit-tested. Prices here are tax-INCLUSIVE (see pricing.ts).
//
// Discount and tax: a discount is given on the tax-inclusive price, so it
// reduces the taxable value too. The tax breakup shown on the bill is scaled
// by (subtotal - discount) / subtotal, i.e. the discount is spread pro-rata
// over the lines. Loyalty points are a form of tender, not a price reduction,
// so redeeming them does not change the tax. Tips and delivery fees are
// outside the taxable subtotal.

import { BadRequestException } from '@nestjs/common';
import { computeOrderTotals, round2, type PricedLine } from './pricing';

export interface BillInput {
  lines: PricedLine[];
  /** Manual percentage discount entered by the cashier. */
  discountPercent?: number;
  /** Manual flat discount entered by the cashier. */
  discountFlat?: number;
  /** Coupon / happy-hour discount resolved by the server. */
  autoDiscount?: number;
  /** Currency value of the loyalty points the guest wants to redeem. */
  loyaltyDiscountRequested?: number;
  tip?: number;
  deliveryFee?: number;
}

export interface Bill {
  subtotal: number;
  /** Manual + coupon/promotion discount, never more than the subtotal. */
  discountAmount: number;
  /** discountAmount as a percentage of the subtotal (0 when there is none). */
  discountPercent: number;
  /** Tax breakup after the discount. */
  taxAmount: number;
  loyaltyDiscountAmount: number;
  tipAmount: number;
  deliveryFee: number;
  /** What the guest owes: subtotal - discounts - loyalty + tip + delivery. */
  totalDue: number;
}

export function computeBill(input: BillInput): Bill {
  const totals = computeOrderTotals(
    input.lines,
    input.discountPercent ?? 0,
    (input.discountFlat ?? 0) + (input.autoDiscount ?? 0),
  );
  const loyaltyDiscountAmount = round2(
    Math.min(
      Math.max(input.loyaltyDiscountRequested ?? 0, 0),
      totals.totalAmount,
    ),
  );
  const tipAmount = round2(input.tip ?? 0);
  const deliveryFee = round2(input.deliveryFee ?? 0);
  const taxAmount =
    totals.subtotal > 0
      ? round2(
          (totals.taxAmount * (totals.subtotal - totals.discountAmount)) /
            totals.subtotal,
        )
      : 0;
  return {
    subtotal: totals.subtotal,
    discountAmount: totals.discountAmount,
    discountPercent: discountPercentOf(totals.subtotal, totals.discountAmount),
    taxAmount,
    loyaltyDiscountAmount,
    tipAmount,
    deliveryFee,
    totalDue: round2(
      totals.totalAmount - loyaltyDiscountAmount + tipAmount + deliveryFee,
    ),
  };
}

/**
 * How many points a bill of `amount` can actually absorb at `pointValue` per
 * point. computeBill caps the currency discount, but the point *count* is what
 * gets debited from the customer — cap that too or a small bill can burn a
 * large balance for no extra discount.
 */
export function affordableLoyaltyPoints(
  amount: number,
  pointValue: number,
  requested: number,
): number {
  if (!(amount > 0) || !(pointValue > 0)) return 0;
  return Math.max(
    0,
    Math.min(Math.floor(requested), Math.floor(amount / pointValue)),
  );
}

/** The percentage equivalent of a currency discount, to 2 decimals. */
export function discountPercentOf(
  subtotal: number,
  discountAmount: number,
): number {
  if (subtotal <= 0 || discountAmount <= 0) return 0;
  return round2((discountAmount / subtotal) * 100);
}

/** How the manual discount was entered, for the audit trail and the bill. */
export function manualDiscountEntry(
  percent: number,
  flat: number,
): { type: 'PERCENT' | 'FIXED'; value: number } | null {
  if (percent > 0) return { type: 'PERCENT', value: round2(percent) };
  if (flat > 0) return { type: 'FIXED', value: round2(flat) };
  return null;
}

export interface PaymentLineInput {
  method: string;
  /** Applied to the bill. */
  amount: number;
  /** Cash handed over, if more than `amount`. */
  tendered?: number;
  reference?: string;
  /** Card scheme funding ('debit' | 'credit' ...), when a card was tendered. */
  cardFunding?: string | null;
  /** Card-receipt lines captured from the gateway, when present. */
  cardTerminalLines?: string[];
}

export interface SettledPayment {
  method: string;
  amount: number;
  tendered: number | null;
  changeGiven: number | null;
  reference?: string;
  /** Card scheme funding from the gateway, for the DE receipt's pay case. */
  cardFunding?: string | null;
  /** Card-receipt lines from the gateway, printed and fiscalised. */
  cardTerminalLines?: string[];
}

export interface Settlement {
  payments: SettledPayment[];
  /** Applied by these payments, including any gift card. */
  paidNow: number;
  /** Still owed after these payments. */
  balanceAfter: number;
  /** Change to hand back across the cash lines. */
  changeDue: number;
  fullyPaid: boolean;
}

/**
 * Validates and normalises a set of payments against what is still owed.
 *
 * `amount` on a stored payment is what was applied to the bill, so revenue and
 * the till stay right. Handing over more cash than due is recorded as
 * `tendered` with the difference as `changeGiven`. For older clients that
 * simply send an `amount` above the balance, the excess is treated as change
 * on the cash lines (last first); an excess no cash line can absorb is an
 * error, never a silent overpayment.
 */
/**
 * Default for the cash ceiling below: the largest cash a single checkout may
 * hand over, in currency units. Per line, the whole CASH tender counts (the
 * amount applied plus any change), and all cash lines of one checkout add up.
 * Exactly the limit stays allowed - only more is blocked. A restaurant can
 * configure its own limit (or 0 = no limit) via maxCashTenderAmount.
 */
export const DEFAULT_MAX_CASH_TENDER_TOTAL = 10_000;

export function settlePayments(args: {
  balance: number;
  payments: PaymentLineInput[];
  /** Already applied from a gift card in this same settlement. */
  giftCardApplied?: number;
  allowPartial?: boolean;
  /** The restaurant's cash ceiling; 0 = no limit. Defaults when omitted. */
  maxCashTenderAmount?: number;
  /**
   * How the refusal names the two amounts. The caller supplies a formatter
   * for the restaurant's market (10.000,00 € vs €10,000.00); the plain
   * two-decimal default keeps the helper free of locale state.
   */
  formatMoney?: (value: number) => string;
}): Settlement {
  const balance = round2(args.balance);
  const giftCardApplied = round2(args.giftCardApplied ?? 0);

  const lines: SettledPayment[] = args.payments.map((p) => {
    // A gift card is never a client-declared tender line. The only code that
    // records a GIFT_CARD payment is the server's own giftCards.debit() behind
    // `giftCardCode`, and it pushes its row only after the card balance
    // actually moved. Accepting a client-supplied GIFT_CARD line here would
    // settle a bill with no money and no card debit.
    if (p.method === 'GIFT_CARD') {
      throw new BadRequestException(
        'A gift card is applied with its code, not as a payment line',
      );
    }
    const amount = round2(p.amount);
    if (!(amount > 0)) {
      throw new BadRequestException('Each payment must be more than zero');
    }
    if (p.tendered !== undefined) {
      if (p.method !== 'CASH') {
        throw new BadRequestException(
          'Only a cash payment can have an amount received',
        );
      }
      const tendered = round2(p.tendered);
      if (tendered < amount) {
        throw new BadRequestException(
          'The amount received cannot be less than the payment',
        );
      }
      return {
        method: p.method,
        amount,
        tendered,
        changeGiven: round2(tendered - amount),
        reference: p.reference,
        cardFunding: p.cardFunding,
        cardTerminalLines: p.cardTerminalLines,
      };
    }
    return {
      method: p.method,
      amount,
      tendered: null,
      changeGiven: null,
      reference: p.reference,
      cardFunding: p.cardFunding,
      cardTerminalLines: p.cardTerminalLines,
    };
  });

  // GwG-style cash ceiling, enforced on what was actually handed over: a
  // cash line's `tendered` when it gave one, else its applied amount. The
  // excess pass below may later shrink a line, but handing over more than
  // this much cash in one checkout is refused up front, whatever the balance.
  // Per check the SUM of all cash lines: 8,000 cash + 5,000 card is fine,
  // while 8,000 + 3,000 cash beside a 2,000 card is refused. Exactly
  // 10,000.00 stays allowed - only more is blocked.
  const cashTendered = args.payments.reduce(
    (sum, p) =>
      p.method === 'CASH' ? round2(sum + (p.tendered ?? p.amount)) : sum,
    0,
  );
  // 0 = the restaurant turned the ceiling off; no other value can disable it.
  const maxCashTenderAmount = round2(
    args.maxCashTenderAmount ?? DEFAULT_MAX_CASH_TENDER_TOTAL,
  );
  if (maxCashTenderAmount > 0 && cashTendered > maxCashTenderAmount) {
    const money = args.formatMoney ?? ((value: number) => value.toFixed(2));
    throw new BadRequestException(
      `A cash payment over ${money(maxCashTenderAmount)} is not accepted (${money(cashTendered)} handed over) - pay the rest by card`,
    );
  }

  let excess = round2(
    lines.reduce((sum, l) => sum + l.amount, 0) + giftCardApplied - balance,
  );
  if (excess > 0) {
    for (let i = lines.length - 1; i >= 0 && excess > 0; i--) {
      const line = lines[i];
      if (line.method !== 'CASH') continue;
      const take = Math.min(excess, line.amount);
      const handedOver = line.tendered ?? line.amount;
      line.amount = round2(line.amount - take);
      line.tendered = handedOver;
      line.changeGiven = round2(handedOver - line.amount);
      excess = round2(excess - take);
    }
    if (excess > 0) {
      throw new BadRequestException(
        `Payments exceed the amount due (${balance}) - only cash can be over-tendered`,
      );
    }
  }

  const kept = lines.filter((l) => l.amount > 0);
  const paidNow = round2(
    kept.reduce((sum, l) => sum + l.amount, 0) + giftCardApplied,
  );
  const balanceAfter = round2(balance - paidNow);
  const fullyPaid = balanceAfter <= 0;

  if (!fullyPaid && !args.allowPartial) {
    throw new BadRequestException(
      `Payments (${paidNow}) do not cover the total due (${balance})`,
    );
  }
  if (!fullyPaid && paidNow <= 0) {
    throw new BadRequestException('Enter a payment to record');
  }

  return {
    payments: kept,
    paidNow,
    balanceAfter: Math.max(balanceAfter, 0),
    // Change sums over ALL cash lines, not just the kept ones: a line whose
    // applied amount was reduced to 0 (its whole amount absorbed as excess)
    // still handed over cash that the till owes back as change. Filtering by
    // `kept` silently discarded that change.
    changeDue: round2(lines.reduce((sum, l) => sum + (l.changeGiven ?? 0), 0)),
    fullyPaid,
  };
}

/**
 * How far below the menu price a staff-typed line price is, in percent of the
 * menu price for that same portion. Zero or negative when the line is at or
 * above the menu price — a surcharge is a different decision, not a discount.
 */
export function linePriceDiscountPercent(
  unitCharged: number,
  unitList: number,
): number {
  if (unitList <= 0) return 0;
  const below = unitList - unitCharged;
  if (below <= 0) return 0;
  return round2((below / unitList) * 100);
}

/**
 * Guardrails for a staff-typed line price (the HALF/FULL/CUSTOM price a waiter
 * types on a bill). A price below the menu price is a manual discount in
 * substance and answers to the same cap and reason rule as one typed at
 * checkout; a price above it is a surcharge and is deliberately unrestricted
 * (owner decision 2026-12-15: Variant A, surcharges allowed).
 *
 * Measured per line, against the menu price of the same portion — that is the
 * only baseline a line has. A CUSTOM portion is measured against the item's own
 * price: a staff-typed "half portion" at 50 for a 100 item is a 50 % discount and
 * must be capped, while a larger custom portion above the item price is a
 * surcharge and stays free.
 */
export function assertLinePriceAllowed(args: {
  /** What the line is actually charged per unit. */
  unitCharged: number;
  /** What the menu would charge for the same portion; 0 when it has none. */
  unitList: number;
  /** Restaurant cap in percent; 100 means no cap. */
  maxPercent: number;
  requireReason: boolean;
  reason?: string;
  /** discounts.unlimited, or an owner/administrator. */
  mayExceedCap: boolean;
}): void {
  const percent = linePriceDiscountPercent(args.unitCharged, args.unitList);
  if (percent > 0 && !args.mayExceedCap && percent > args.maxPercent) {
    throw new BadRequestException(
      `A typed price this far below the menu price needs a manager - this line is ${percent}% below (limit ${args.maxPercent}%)`,
    );
  }
  if (percent > 0 && args.requireReason && !args.reason?.trim()) {
    throw new BadRequestException(
      'Enter a reason for the typed price on this line',
    );
  }
}

/**
 * Discount guardrails for a manual (cashier-entered) discount.
 *
 * The cap is a share of the bill subtotal, so a flat amount is compared by its
 * percentage equivalent. Coupons and happy hour are rule-driven, not typed in,
 * and are not subject to the cap. Throws when the discount is over the cap for
 * someone without the override, or when a reason is required but missing.
 */
export function assertManualDiscountAllowed(args: {
  subtotal: number;
  discountPercent?: number;
  discountFlat?: number;
  /** Restaurant cap in percent; 100 means no cap. */
  maxPercent: number;
  requireReason: boolean;
  reason?: string;
  /** discounts.unlimited, or an owner/administrator. */
  mayExceedCap: boolean;
}): void {
  const entry = manualDiscountEntry(
    args.discountPercent ?? 0,
    args.discountFlat ?? 0,
  );
  if (!entry) return;
  const percent =
    entry.type === 'PERCENT'
      ? entry.value
      : discountPercentOf(args.subtotal, entry.value);
  if (!args.mayExceedCap && percent > args.maxPercent) {
    throw new BadRequestException(
      `Discounts above ${args.maxPercent}% need a manager - this one is ${percent}%`,
    );
  }
  if (args.requireReason && !args.reason?.trim()) {
    throw new BadRequestException('Enter a reason for the discount');
  }
}
