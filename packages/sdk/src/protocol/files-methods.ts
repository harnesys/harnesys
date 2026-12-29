import { z } from 'zod';
import { addonMethod } from './method-spec.ts';
import {
  FileReadParamsSchema,
  FileReadResultSchema,
  FileStatParamsSchema,
  FileStatResultSchema,
  FileWriteParamsSchema,
  FileWriteResultSchema,
} from './shared.ts';

const FileLocateParamsSchema = z.object({
  scope: z.enum(['thread', 'workspace']),
});

const FileLocateResultSchema = z.object({
  path: z.string().min(1),
});

const FileAttachParamsSchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1).max(255).optional(),
  mediaType: z.string().min(1).max(200).optional(),
});

const FileChatLinkSchema = z.discriminatedUnion('source', [
  z.object({
    source: z.literal('thread'),
    threadId: z.string().min(1),
    path: z.string().min(1),
  }),
  z.object({
    source: z.literal('project'),
    projectId: z.string().min(1),
    path: z.string().min(1),
    worktreeId: z.string().min(1).optional(),
  }),
]);

const FileAttachResultSchema = z.object({
  path: z.string().min(1),
  name: z.string().min(1),
  mediaType: z.string().min(1),
  kind: z.enum(['image', 'audio', 'video', 'file']),
  sizeBytes: z.number().int().nonnegative(),
  link: FileChatLinkSchema,
});

export const filesMethods = {
  'files.stat': addonMethod(FileStatParamsSchema, FileStatResultSchema, 'files.read'),
  'files.read': addonMethod(FileReadParamsSchema, FileReadResultSchema, 'files.read'),
  'files.write': addonMethod(FileWriteParamsSchema, FileWriteResultSchema, 'files.write'),
  'files.locate': addonMethod(FileLocateParamsSchema, FileLocateResultSchema, 'files.locate'),
  'files.attach': addonMethod(FileAttachParamsSchema, FileAttachResultSchema, 'files.write'),
};
