import { z } from 'zod';
import { BoardRuleSchema, BoardStatusSchema, BoardTemplateKeySchema } from './boards.ts';
import {
  IssueBoardMaxConcurrentRunsSchema,
  IssueBoardMaxRunsPerStatusSchema,
} from './issue-reliability.ts';

export const IssueBoardStatusSchema = z.enum(['active', 'archived']);
export type IssueBoardStatus = z.infer<typeof IssueBoardStatusSchema>;

export const IssueBoardStatusPublicSchema = BoardStatusSchema.extend({
  attempts: z.number().int().nonnegative().optional(),
});
export type IssueBoardStatusPublic = z.infer<typeof IssueBoardStatusPublicSchema>;

export const IssueBoardPublicSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string(),
  color: z.string(),
  icon: z.string(),
  departmentId: z.string().nullable(),
  status: IssueBoardStatusSchema,
  archivedAt: z.string().nullable(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
  statuses: z.array(IssueBoardStatusPublicSchema),
  rules: z.array(BoardRuleSchema),
  maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema,
  maxConcurrentRuns: IssueBoardMaxConcurrentRunsSchema.nullable(),
});
export type IssueBoardPublic = z.infer<typeof IssueBoardPublicSchema>;

export const CreateIssueBoardBodySchema = z
  .object({
    name: z.string().trim().min(1),
    description: z.string().trim().optional(),
    color: z.string().trim().optional(),
    icon: z.string().trim().optional(),
    template: BoardTemplateKeySchema.optional(),
    statuses: z.array(BoardStatusSchema).min(2).optional(),
    departmentId: z.string().uuid().nullable().optional(),
    maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema.optional(),
    maxConcurrentRuns: IssueBoardMaxConcurrentRunsSchema.nullable().optional(),
  })
  .refine((body) => (body.template === undefined) !== (body.statuses === undefined), {
    message: 'provide either template or statuses',
    path: ['template'],
  });
export type CreateIssueBoardBody = z.infer<typeof CreateIssueBoardBodySchema>;

export const UpdateIssueBoardBodySchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  color: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  departmentId: z.string().uuid().nullable().optional(),
  maxRunsPerStatus: IssueBoardMaxRunsPerStatusSchema.optional(),
  maxConcurrentRuns: IssueBoardMaxConcurrentRunsSchema.nullable().optional(),
});
export type UpdateIssueBoardBody = z.infer<typeof UpdateIssueBoardBodySchema>;

export const ListIssueBoardsResponseSchema = z.object({
  items: z.array(IssueBoardPublicSchema),
});
export type ListIssueBoardsResponse = z.infer<typeof ListIssueBoardsResponseSchema>;

export const GetIssueBoardResponseSchema = z.object({
  board: IssueBoardPublicSchema,
});
export type GetIssueBoardResponse = z.infer<typeof GetIssueBoardResponseSchema>;

export const CreateIssueBoardResponseSchema = z.object({
  board: IssueBoardPublicSchema,
});
export type CreateIssueBoardResponse = z.infer<typeof CreateIssueBoardResponseSchema>;
