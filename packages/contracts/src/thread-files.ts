import { z } from 'zod';

export const THREAD_FILE_ROOTS = ['attachments', 'thread', 'tool-outputs'] as const;
export const ThreadFileRootSchema = z.enum(THREAD_FILE_ROOTS);
export type ThreadFileRoot = z.infer<typeof ThreadFileRootSchema>;

export const ThreadFilePathQuerySchema = z.object({
  path: z.string().min(1),
});
export type ThreadFilePathQuery = z.infer<typeof ThreadFilePathQuerySchema>;

export const MAX_THREAD_TREE_ENTRIES = 500;

export const ThreadFileEntryTypeSchema = z.enum(['file', 'dir']);
export type ThreadFileEntryType = z.infer<typeof ThreadFileEntryTypeSchema>;

export const ThreadFileEntrySchema = z.object({
  name: z.string().min(1),
  path: z.string(),
  type: ThreadFileEntryTypeSchema,
  size: z.number().int().nonnegative().optional(),
  count: z.number().int().nonnegative().optional(),
});
export type ThreadFileEntry = z.infer<typeof ThreadFileEntrySchema>;

export const ThreadFilesTreeResponseSchema = z.object({
  subPath: z.string(),
  entries: z.array(ThreadFileEntrySchema),
  truncated: z.boolean().optional(),
});
export type ThreadFilesTreeResponse = z.infer<typeof ThreadFilesTreeResponseSchema>;

export const ThreadFilesQuerySchema = z.object({
  subPath: z.string().default(''),
});
export type ThreadFilesQuery = z.infer<typeof ThreadFilesQuerySchema>;
