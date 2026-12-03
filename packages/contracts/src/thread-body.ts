import { z } from 'zod';
import { ThreadMemberRoleSchema, ThreadVisibilitySchema } from './thread.ts';

export const CreateDirectThreadBodySchema = z.object({
  actorId: z.string().uuid(),
  title: z.string().trim().min(1).max(120).optional(),
});
export type CreateDirectThreadBody = z.infer<typeof CreateDirectThreadBodySchema>;

export const AddThreadMemberBodySchema = z.object({
  actorId: z.string().uuid(),
  role: ThreadMemberRoleSchema.optional(),
});
export type AddThreadMemberBody = z.infer<typeof AddThreadMemberBodySchema>;

export const UpdateThreadMemberBodySchema = z.object({
  role: ThreadMemberRoleSchema,
});
export type UpdateThreadMemberBody = z.infer<typeof UpdateThreadMemberBodySchema>;

export const UpdateThreadVisibilityBodySchema = z.object({
  visibility: ThreadVisibilitySchema,
});
export type UpdateThreadVisibilityBody = z.infer<typeof UpdateThreadVisibilityBodySchema>;

export const UpdateThreadReadStateBodySchema = z
  .object({
    read: z.boolean().optional(),
    muted: z.boolean().optional(),
  })
  .refine((body) => body.read !== undefined || body.muted !== undefined, {
    message: 'at least one of read or muted is required',
  });
export type UpdateThreadReadStateBody = z.infer<typeof UpdateThreadReadStateBodySchema>;
