import { z } from 'zod';

export const ThreadCategorySchema = z.enum([
  'agents',
  'evals',
  'groups',
  'issues',
  'people',
  'runs',
  'workflows',
]);
export type ThreadCategory = z.infer<typeof ThreadCategorySchema>;

const ThreadCategoriesQuerySchema = z.string().refine(
  (value) =>
    value
      .split(',')
      .filter((item) => item.length > 0)
      .every((item) => ThreadCategorySchema.safeParse(item).success),
  'invalid thread categories',
);

export const ListThreadsQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
  includeWorkflows: z.enum(['true', 'false']).optional(),
  categories: ThreadCategoriesQuerySchema.optional(),
  issueBoardId: z.string().min(1).optional(),
  excludeIssueStatusKeys: z.string().optional(),
  onlyActive: z.enum(['true', 'false']).optional(),
  excludeFinished: z.enum(['true', 'false']).optional(),
});
export type ListThreadsQuery = z.infer<typeof ListThreadsQuerySchema>;
