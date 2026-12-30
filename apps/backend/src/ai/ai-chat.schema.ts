import { z } from 'zod';

// The chat body is bound here rather than trusted as a plain interface: the
// endpoint spends the restaurant's paid LLM key, so an unvalidated body is a
// free budget burn plus a prompt-injection surface.
//
// `role` is deliberately only user|assistant. A client-sent `system` message
// would be appended after SYSTEM_GUIDE_PROMPT at the provider, so it could
// override the guide prompt and tell the model to ignore the permission checks
// the action layer relies on. The guide prompt is the server's, not the client's.
export const chatMessageSchema = z
  .object({
    role: z.enum(['user', 'assistant']),
    content: z.string().max(8_000),
    image: z
      .object({
        mimeType: z.enum(['image/png', 'image/jpeg', 'image/webp']),
        // ~5.5 MB of base64 is ~4 MB decoded. The vision model needs the bytes
        // in-process, so an unbounded string is a memory lever, not a feature.
        data: z.string().max(5_500_000),
      })
      .strict()
      .optional(),
  })
  .strict();

export const chatSchema = z
  .object({
    messages: z.array(chatMessageSchema).min(1).max(20),
    branchId: z.string().max(100).optional(),
    model: z.string().max(60).optional(),
  })
  .strict();

export const executeActionSchema = z
  .object({
    branchId: z.string().max(100).optional(),
    actionPayload: z.record(z.string(), z.unknown()).default({}),
  })
  .strict();

export type ChatBody = z.infer<typeof chatSchema>;
export type ExecuteActionBody = z.infer<typeof executeActionSchema>;
