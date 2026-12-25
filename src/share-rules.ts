import { z } from 'zod';

/** Open chats that one person may have before the next one goes to somebody else. */
export const limit = z.number().int().min(1).max(500);

/** The rules for the whole business, as the settings send them. */
export const shareRules = z.strictObject({
  by: z.enum(['turn', 'capacity']),
  limit,
  /** Working minutes until a waiting chat leaves somebody who is away. Null leaves it with them. */
  awayMinutes: z.number().int().min(1).max(1440).nullable(),
});
export type ShareRules = z.infer<typeof shareRules>;
