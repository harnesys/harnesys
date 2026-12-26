import { z } from 'zod';

export const THREAD_MESSAGE_RATING_DISLIKE = 0 as const;
export const THREAD_MESSAGE_RATING_LIKE = 1 as const;
export const ThreadMessageRatingValueSchema = z.union([z.literal(0), z.literal(1)]);
export type ThreadMessageRatingValue = z.infer<typeof ThreadMessageRatingValueSchema>;

export const ThreadMessageRatingSchema = z.object({
  threadSeq: z.number().int().positive(),
  value: ThreadMessageRatingValueSchema,
  updatedAt: z.string().min(1),
});
export type ThreadMessageRating = z.infer<typeof ThreadMessageRatingSchema>;

export const ListThreadMessageRatingsResponseSchema = z.object({
  items: z.array(ThreadMessageRatingSchema),
});
export type ListThreadMessageRatingsResponse = z.infer<
  typeof ListThreadMessageRatingsResponseSchema
>;

export const SetThreadMessageRatingBodySchema = z.object({
  value: ThreadMessageRatingValueSchema,
});
export type SetThreadMessageRatingBody = z.infer<typeof SetThreadMessageRatingBodySchema>;
