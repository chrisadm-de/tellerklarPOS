import { z } from "zod";

// Upper bound for a single gift card's face value. Issuing a card creates
// spendable balance with no payment behind it, so the ceiling is what bounds
// the blast radius of one mistaken or malicious issue action. Raise it
// deliberately (and say why) rather than removing it.
export const GIFT_CARD_MAX_VALUE = 10_000;

export const issueGiftCardSchema = z.object({
  initialValue: z.coerce.number().positive().max(GIFT_CARD_MAX_VALUE),
  customerId: z.string().optional(),
});
export type IssueGiftCardDto = z.infer<typeof issueGiftCardSchema>;
