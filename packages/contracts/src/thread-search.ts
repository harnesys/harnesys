import { z } from 'zod';

export const ThreadSearchQuerySchema = z.object({
  q: z.string().trim().min(1).max(500),
  limit: z.coerce.number().int().min(1).max(50).optional(),
});
export type ThreadSearchQuery = z.infer<typeof ThreadSearchQuerySchema>;

export const ThreadSearchHitSchema = z.object({
  threadId: z.string().min(1),
  threadSeq: z.number().int().nonnegative(),
  role: z.enum(['user', 'assistant']),
  author: z.string().optional(),
  text: z.string(),
});
export type ThreadSearchHit = z.infer<typeof ThreadSearchHitSchema>;

export const ThreadSearchResponseSchema = z.object({
  hits: z.array(ThreadSearchHitSchema),
  hasMore: z.boolean(),
});
export type ThreadSearchResponse = z.infer<typeof ThreadSearchResponseSchema>;
