/**
 * Whether a business day is already accounted for: its cash count is written,
 * or it sits inside a locked month/year closing.
 *
 * An offline sale can be up to 90 days old when it syncs (see sold-at.ts), so
 * it can land in a day whose closing and Z-report were written days ago. The
 * money is real and must still be recorded, but the day's figures no longer
 * include it, so the owner has to see that rather than discover it in a
 * reconciliation later (C17).
 *
 * Deliberately read-only and narrow: it answers one question about one day and
 * leaves the decision (record and flag, or refuse) to the caller.
 */
export interface ClosedDayClient {
  cashClosing: {
    findUnique(args: {
      where: {
        branchId_businessDate: { branchId: string; businessDate: Date };
      };
      select: { id: true };
    }): Promise<{ id: string } | null>;
  };
  periodClosing: {
    findFirst(args: {
      where: {
        branchId: string;
        periodStart: { lte: Date };
        periodEnd: { gte: Date };
      };
      select: { id: true; periodKind: true };
    }): Promise<{ id: string; periodKind: string } | null>;
  };
}

/** Midnight UTC of a `YYYY-MM-DD` day, which is how the closing tables store a date. */
export const closingDay = (date: string) => new Date(`${date}T00:00:00.000Z`);

export type ClosedDay =
  | { closed: false }
  | { closed: true; kind: 'CASH' }
  | { closed: true; kind: 'PERIOD'; periodKind: string };

export async function closedDayOf(
  prisma: ClosedDayClient,
  branchId: string,
  businessDate: string,
): Promise<ClosedDay> {
  const day = closingDay(businessDate);
  const cash = await prisma.cashClosing.findUnique({
    where: { branchId_businessDate: { branchId, businessDate: day } },
    select: { id: true },
  });
  if (cash) return { closed: true, kind: 'CASH' };

  const period = await prisma.periodClosing.findFirst({
    where: {
      branchId,
      periodStart: { lte: day },
      periodEnd: { gte: day },
    },
    select: { id: true, periodKind: true },
  });
  if (period)
    return { closed: true, kind: 'PERIOD', periodKind: period.periodKind };

  return { closed: false };
}
