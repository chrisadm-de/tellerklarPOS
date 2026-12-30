import { z } from "zod";

// Upper bound for a single gift card's face value. Issuing a card creates
// spendable balance with no payment behind it, so the ceiling is what bounds
// the blast radius of one mistaken or malicious issue action. Raise it
// deliberately (and say why) rather than removing it.
export const GIFT_CARD_MAX_VALUE = 10_000;

// Ceiling for the value a single branch may have outstanding across ALL its
// active cards. The per-card ceiling above bounds one mistake; this bounds the
// sum, which is what a stolen tablet with customers.manage can mint in a loop:
// ten 10 000 cards are still ten cards, each "valid", together 100 000 of
// spendable value with no sale behind any of them.
export const GIFT_CARD_MAX_OUTSTANDING = 25_000;

export const issueGiftCardSchema = z.object({
  initialValue: z.coerce.number().positive().max(GIFT_CARD_MAX_VALUE),
  customerId: z.string().optional(),
});
export type IssueGiftCardDto = z.infer<typeof issueGiftCardSchema>;
