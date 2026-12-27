import { BadRequestException } from '@nestjs/common';
import { priceLine } from './pricing';
import {
  affordableLoyaltyPoints,
  assertLinePriceAllowed,
  assertManualDiscountAllowed,
  computeBill,
  discountPercentOf,
  linePriceDiscountPercent,
  manualDiscountEntry,
  settlePayments,
} from './settlement';

const line = (price: number, qty = 1, tax = 0) =>
  priceLine({ quantity: qty, unitPriceInclusive: price, taxRatePercent: tax });

describe('affordableLoyaltyPoints', () => {
  it('caps the debited points to the value the bill can absorb', () => {
    expect(affordableLoyaltyPoints(100, 1, 1000)).toBe(100);
    expect(affordableLoyaltyPoints(100, 2, 100)).toBe(50);
    expect(affordableLoyaltyPoints(100, 0, 100)).toBe(0);
    expect(affordableLoyaltyPoints(100, 1, 40)).toBe(40);
  });
});

describe('computeBill', () => {
  it('has no discount, tax-inclusive total equals subtotal', () => {
    const b = computeBill({ lines: [line(118, 1, 18)] });
    expect(b).toMatchObject({
      subtotal: 118,
      discountAmount: 0,
      discountPercent: 0,
      taxAmount: 18,
      totalDue: 118,
    });
  });

  it('shows a percentage discount as both percent and amount', () => {
    const b = computeBill({ lines: [line(200, 1, 0)], discountPercent: 10 });
    expect(b.discountAmount).toBe(20);
    expect(b.discountPercent).toBe(10);
    expect(b.totalDue).toBe(180);
  });

  it('shows a flat discount with its percentage equivalent', () => {
    const b = computeBill({ lines: [line(300, 1, 0)], discountFlat: 45 });
    expect(b.discountAmount).toBe(45);
    expect(b.discountPercent).toBe(15);
    expect(b.totalDue).toBe(255);
  });

  it('adds a coupon on top of the manual discount without applying it twice', () => {
    const b = computeBill({
      lines: [line(1000, 1, 0)],
      discountPercent: 10,
      autoDiscount: 50,
    });
    expect(b.discountAmount).toBe(150);
    expect(b.discountPercent).toBe(15);
    expect(b.totalDue).toBe(850);
  });

  it('never discounts below zero', () => {
    const b = computeBill({ lines: [line(100)], discountFlat: 500 });
    expect(b.discountAmount).toBe(100);
    expect(b.discountPercent).toBe(100);
    expect(b.totalDue).toBe(0);
  });

  it('reduces the tax breakup pro-rata with the discount', () => {
    // 118 incl. 18% -> 18 tax; 50% off leaves 59 incl. 9 tax.
    const b = computeBill({ lines: [line(118, 1, 18)], discountPercent: 50 });
    expect(b.taxAmount).toBe(9);
    expect(b.totalDue).toBe(59);
  });

  it('adds tip and delivery fee outside the taxable subtotal', () => {
    const b = computeBill({
      lines: [line(118, 1, 18)],
      discountPercent: 10,
      tip: 12.5,
      deliveryFee: 30,
    });
    expect(b.discountAmount).toBe(11.8);
    expect(b.taxAmount).toBe(16.2);
    expect(b.totalDue).toBe(148.7); // 118 - 11.8 + 12.5 + 30
  });

  it('caps loyalty redemption at the discounted total and leaves tax alone', () => {
    const b = computeBill({
      lines: [line(118, 1, 18)],
      loyaltyDiscountRequested: 500,
    });
    expect(b.loyaltyDiscountAmount).toBe(118);
    expect(b.taxAmount).toBe(18);
    expect(b.totalDue).toBe(0);
  });

  it('rounds to 2 decimals consistently', () => {
    const b = computeBill({ lines: [line(33.33, 3, 5)], discountPercent: 7.5 });
    expect(b.subtotal).toBe(99.99);
    expect(b.discountAmount).toBe(7.5);
    expect(b.totalDue).toBe(92.49);
  });

  it('handles an empty bill', () => {
    expect(computeBill({ lines: [] }).totalDue).toBe(0);
  });
});

describe('discount helpers', () => {
  it('computes the percentage equivalent', () => {
    expect(discountPercentOf(200, 20)).toBe(10);
    expect(discountPercentOf(0, 20)).toBe(0);
    expect(discountPercentOf(200, 0)).toBe(0);
  });
  it('remembers how the manual discount was entered', () => {
    expect(manualDiscountEntry(10, 0)).toEqual({ type: 'PERCENT', value: 10 });
    expect(manualDiscountEntry(0, 40)).toEqual({ type: 'FIXED', value: 40 });
    expect(manualDiscountEntry(0, 0)).toBeNull();
  });
});

describe('settlePayments', () => {
  it('accepts exactly 10,000.00 in cash (limit is strict >)', () => {
    const s = settlePayments({
      balance: 10_000,
      payments: [{ method: 'CASH', amount: 10_000 }],
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('refuses a single cash payment above 10,000', () => {
    expect(() =>
      settlePayments({
        balance: 50_000,
        payments: [{ method: 'CASH', amount: 12_000 }],
      }),
    ).toThrow(/over 10000.00 is not accepted \(12000.00 handed over\)/);
  });

  it('refuses summed cash lines over 10,000 even beside card tender', () => {
    expect(() =>
      settlePayments({
        balance: 50_000,
        payments: [
          { method: 'CASH', amount: 8_000 },
          { method: 'CASH', amount: 3_000 },
          { method: 'CARD', amount: 2_000 },
        ],
      }),
    ).toThrow(/over 10000.00 is not accepted \(11000.00 handed over\)/);
  });

  it('counts cash change handed over, not just the applied amount', () => {
    expect(() =>
      settlePayments({
        balance: 50_000,
        payments: [{ method: 'CASH', amount: 9_500, tendered: 10_500 }],
      }),
    ).toThrow(/over 10000.00 is not accepted \(10500.00 handed over\)/);
  });

  it('honours a lower per-restaurant limit', () => {
    expect(() =>
      settlePayments({
        balance: 50_000,
        payments: [{ method: 'CASH', amount: 6_000 }],
        maxCashTenderAmount: 5_000,
      }),
    ).toThrow(/over 5000.00 is not accepted \(6000.00 handed over\)/);
  });

  it('lets exactly the configured limit through', () => {
    const s = settlePayments({
      balance: 5_000,
      payments: [{ method: 'CASH', amount: 5_000 }],
      maxCashTenderAmount: 5_000,
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('treats 0 as the limit being off', () => {
    const s = settlePayments({
      balance: 50_000,
      payments: [{ method: 'CASH', amount: 50_000 }],
      maxCashTenderAmount: 0,
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('allows 8,000 cash beside 5,000 card (mixed tender under the cap)', () => {
    const s = settlePayments({
      balance: 13_000,
      payments: [
        { method: 'CASH', amount: 8_000 },
        { method: 'CARD', amount: 5_000 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('settles an exact single payment', () => {
    const s = settlePayments({
      balance: 100,
      payments: [{ method: 'UPI', amount: 100 }],
    });
    expect(s).toMatchObject({
      fullyPaid: true,
      paidNow: 100,
      balanceAfter: 0,
      changeDue: 0,
    });
  });

  it('records cash handed over and the change given back', () => {
    const s = settlePayments({
      balance: 180,
      payments: [{ method: 'CASH', amount: 180, tendered: 200 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 180,
      tendered: 200,
      changeGiven: 20,
    });
    expect(s.changeDue).toBe(20);
    expect(s.fullyPaid).toBe(true);
  });

  it('treats an over-sized cash amount from an older client as change', () => {
    const s = settlePayments({
      balance: 180,
      payments: [{ method: 'CASH', amount: 200 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 180,
      tendered: 200,
      changeGiven: 20,
    });
    expect(s.paidNow).toBe(180);
  });

  it('supports several methods that add up to the balance', () => {
    const s = settlePayments({
      balance: 500,
      payments: [
        { method: 'CASH', amount: 200 },
        { method: 'CARD', amount: 300 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
    expect(s.payments).toHaveLength(2);
  });

  it('takes change out of the cash line when a card line already covers part', () => {
    const s = settlePayments({
      balance: 500,
      payments: [
        { method: 'CARD', amount: 300 },
        { method: 'CASH', amount: 250, tendered: 250 },
      ],
    });
    expect(s.payments[1]).toMatchObject({
      amount: 200,
      tendered: 250,
      changeGiven: 50,
    });
  });

  it('refuses an overpayment that cash cannot absorb', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CARD', amount: 150 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('refuses a short payment unless partial is allowed', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CASH', amount: 40 }],
      }),
    ).toThrow(/do not cover/);
    const s = settlePayments({
      balance: 100,
      payments: [{ method: 'CASH', amount: 40 }],
      allowPartial: true,
    });
    expect(s).toMatchObject({
      fullyPaid: false,
      paidNow: 40,
      balanceAfter: 60,
    });
  });

  it('refuses a partial settlement with no payment in it', () => {
    expect(() =>
      settlePayments({ balance: 100, payments: [], allowPartial: true }),
    ).toThrow(/Enter a payment/);
  });

  it('counts a gift card toward the balance', () => {
    const s = settlePayments({
      balance: 100,
      giftCardApplied: 60,
      payments: [{ method: 'UPI', amount: 40 }],
    });
    expect(s).toMatchObject({ fullyPaid: true, paidNow: 100 });
  });

  it('allows a zero balance with no payments (fully covered by points)', () => {
    expect(settlePayments({ balance: 0, payments: [] }).fullyPaid).toBe(true);
  });

  it('rejects tendered on a non-cash payment or below the amount', () => {
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CARD', amount: 100, tendered: 120 }],
      }),
    ).toThrow(BadRequestException);
    expect(() =>
      settlePayments({
        balance: 100,
        payments: [{ method: 'CASH', amount: 100, tendered: 90 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('survives binary-float cents', () => {
    const s = settlePayments({
      balance: 0.3,
      payments: [
        { method: 'CASH', amount: 0.1 },
        { method: 'UPI', amount: 0.2 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
  });
});

describe('billing scenarios from the field (350 / 300 / 400, 500 less 50)', () => {
  const bill350 = () => computeBill({ lines: [line(350)] }).totalDue;

  it('exact cash: paid, stored payment is the full 350', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 350 }],
    });
    expect(s.fullyPaid).toBe(true);
    expect(s.payments.map((p) => p.amount)).toEqual([350]);
    expect(s.balanceAfter).toBe(0);
  });

  it('short cash: records 300, never 350, leaves 50 due and is not paid', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 300 }],
      allowPartial: true,
    });
    expect(s.fullyPaid).toBe(false);
    expect(s.paidNow).toBe(300);
    expect(s.payments.map((p) => p.amount)).toEqual([300]);
    expect(s.balanceAfter).toBe(50);
  });

  it('short cash without the partial flag is refused, not silently marked paid', () => {
    expect(() =>
      settlePayments({
        balance: bill350(),
        payments: [{ method: 'CASH', amount: 300 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('excess cash: stores 350 applied, 400 tendered, 50 change, nothing due', () => {
    const s = settlePayments({
      balance: bill350(),
      payments: [{ method: 'CASH', amount: 350, tendered: 400 }],
    });
    expect(s.payments[0]).toMatchObject({
      amount: 350,
      tendered: 400,
      changeGiven: 50,
    });
    expect(s.changeDue).toBe(50);
    expect(s.balanceAfter).toBe(0);
    expect(s.fullyPaid).toBe(true);
  });

  it('change on an over-tendered cash line survives when excess zeroes another line', () => {
    // Guest hands 50 for a 10 line (change 40) plus a 50 line on a 10 bill.
    // The excess reduces the untendered 50 line to 0 and that line drops out
    // of the kept payments. The guest handed 100 in total against a 10 bill,
    // so the till owes 90 in change: 40 from the tendered line plus the 50
    // that was absorbed as excess from the second line. The buggy code
    // reported only 40 because the dropped line's change vanished.
    const s = settlePayments({
      balance: 10,
      payments: [
        { method: 'CASH', amount: 10, tendered: 50 },
        { method: 'CASH', amount: 50 },
      ],
    });
    expect(s.fullyPaid).toBe(true);
    expect(s.balanceAfter).toBe(0);
    expect(s.changeDue).toBe(90);
  });

  it('second part-payment settles only what is left', () => {
    const s = settlePayments({
      balance: 50,
      payments: [{ method: 'UPI', amount: 50 }],
    });
    expect(s.fullyPaid).toBe(true);
  });

  it('500 with a 50 cash discount is 450 payable', () => {
    const b = computeBill({ lines: [line(500)], discountFlat: 50 });
    expect(b.subtotal).toBe(500);
    expect(b.discountAmount).toBe(50);
    expect(b.totalDue).toBe(450);
  });
});

describe('assertManualDiscountAllowed', () => {
  const base = {
    subtotal: 500,
    maxPercent: 10,
    requireReason: false,
    mayExceedCap: false,
  };

  it('allows a discount at or under the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountPercent: 10 }),
    ).not.toThrow();
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountFlat: 50 }),
    ).not.toThrow();
  });

  it('refuses a percentage over the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountPercent: 11 }),
    ).toThrow(/above 10%/);
  });

  it('measures a flat discount by its percentage of the subtotal', () => {
    expect(() =>
      assertManualDiscountAllowed({ ...base, discountFlat: 51 }),
    ).toThrow(BadRequestException);
  });

  it('lets an owner / unlimited grant go past the cap', () => {
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        discountPercent: 100,
        mayExceedCap: true,
      }),
    ).not.toThrow();
  });

  it('default cap of 100 changes nothing', () => {
    expect(() =>
      assertManualDiscountAllowed({
        ...base,
        maxPercent: 100,
        discountPercent: 100,
      }),
    ).not.toThrow();
  });

  it('requires a reason only when configured and a discount is given', () => {
    const req = { ...base, maxPercent: 100, requireReason: true };
    expect(() =>
      assertManualDiscountAllowed({ ...req, discountPercent: 5 }),
    ).toThrow(/reason/);
    expect(() =>
      assertManualDiscountAllowed({ ...req, discountPercent: 5, reason: '  ' }),
    ).toThrow(/reason/);
    expect(() =>
      assertManualDiscountAllowed({
        ...req,
        discountPercent: 5,
        reason: 'Regular guest',
      }),
    ).not.toThrow();
    expect(() => assertManualDiscountAllowed({ ...req })).not.toThrow();
  });
});

// A gift card is only ever applied with its code: the server debits the card
// and adds the GIFT_CARD payment row itself. A client-declared GIFT_CARD
// tender line would settle a bill with no money and no card balance moved,
// so it is refused outright.
describe('settlePayments - gift card is not a client tender line', () => {
  it('refuses a GIFT_CARD payment line that would settle the bill for free', () => {
    expect(() =>
      settlePayments({
        balance: 120,
        payments: [{ method: 'GIFT_CARD', amount: 120 }],
      }),
    ).toThrow(BadRequestException);
  });

  it('refuses a GIFT_CARD line even when mixed with real tender', () => {
    expect(() =>
      settlePayments({
        balance: 120,
        payments: [
          { method: 'CASH', amount: 20 },
          { method: 'GIFT_CARD', amount: 100 },
        ],
      }),
    ).toThrow(BadRequestException);
  });

  it('still counts a server-debited gift card applied through giftCardApplied', () => {
    const s = settlePayments({
      balance: 120,
      payments: [],
      giftCardApplied: 120,
    });
    expect(s).toMatchObject({ fullyPaid: true, paidNow: 120, balanceAfter: 0 });
  });

  it('still accepts STORE_CREDIT, which the checkout debits from the wallet', () => {
    const s = settlePayments({
      balance: 40,
      payments: [{ method: 'STORE_CREDIT', amount: 40 }],
    });
    expect(s).toMatchObject({ fullyPaid: true, paidNow: 40, balanceAfter: 0 });
  });
});

// A typed line price is a manual discount in substance when it is BELOW the
// menu price, and answers to the same cap and reason rule as one typed at
// checkout. A price above the menu price is a surcharge and stays free
// (owner decision 2026-12-15: Variant A, surcharges allowed).
describe('linePriceDiscountPercent', () => {
  it('measures how far below the menu price a line is', () => {
    expect(linePriceDiscountPercent(50, 100)).toBe(50);
    expect(linePriceDiscountPercent(95, 100)).toBe(5);
    expect(linePriceDiscountPercent(100, 100)).toBe(0);
  });

  it('reports no discount for a surcharge', () => {
    expect(linePriceDiscountPercent(120, 100)).toBe(0);
  });

  it('cannot divide by a missing baseline', () => {
    expect(linePriceDiscountPercent(50, 0)).toBe(0);
  });
});

describe('assertLinePriceAllowed', () => {
  const base = {
    unitCharged: 100,
    unitList: 100,
    maxPercent: 10,
    requireReason: false,
    mayExceedCap: false,
  };

  it('allows a line at the menu price', () => {
    expect(() => assertLinePriceAllowed(base)).not.toThrow();
  });

  it('allows a line just inside the cap', () => {
    expect(() =>
      assertLinePriceAllowed({ ...base, unitCharged: 90 }),
    ).not.toThrow();
  });

  it('refuses a line further below the menu price than the cap', () => {
    expect(() => assertLinePriceAllowed({ ...base, unitCharged: 80 })).toThrow(
      /needs a manager/,
    );
  });

  it('lets an owner / unlimited grant go past the cap', () => {
    expect(() =>
      assertLinePriceAllowed({ ...base, unitCharged: 1, mayExceedCap: true }),
    ).not.toThrow();
  });

  it('allows a surcharge above the menu price without a cap or a reason', () => {
    expect(() =>
      assertLinePriceAllowed({
        ...base,
        unitCharged: 250,
        requireReason: true,
      }),
    ).not.toThrow();
  });

  it('requires a reason only when configured and the line is below the menu price', () => {
    const req = { ...base, maxPercent: 100, requireReason: true };
    expect(() => assertLinePriceAllowed({ ...req, unitCharged: 90 })).toThrow(
      /reason/,
    );
    expect(() =>
      assertLinePriceAllowed({ ...req, unitCharged: 90, reason: '  ' }),
    ).toThrow(/reason/);
    expect(() =>
      assertLinePriceAllowed({
        ...req,
        unitCharged: 90,
        reason: 'Staff meal',
      }),
    ).not.toThrow();
  });
});
