import {
  MAX_SEARCH_LIMIT,
  MAX_SEARCH_MASK_CHARS,
  MAX_SEARCH_QUERY_CHARS,
  MAX_SEARCH_REPLACEMENT_CHARS,
} from '@harnesys/contracts';
import { z } from 'zod';

export const WORKER_CONTENT_PATH = '/api/fleet/worker-content';
export const PROXY_CONTENT_TIMEOUT_MS = 30_000;

export const WorkerContentOpSchema = z.enum([
  'tree',
  'read',
  'write',
  'mkdir',
  'remove',
  'move',
  'copy',
  'stat',
  'duplicate',
  'reveal',
  'download',
  'search',
  'replace',
]);
export type WorkerContentOp = z.infer<typeof WorkerContentOpSchema>;

export const WorkerHostOpSchema = z.enum(['assert-dir', 'list-dirs', 'mkdir-dir']);
export type WorkerHostOp = z.infer<typeof WorkerHostOpSchema>;

export const WorkerContentRequestSchema = z.object({
  op: WorkerContentOpSchema,
  sourceId: z.string().min(1),
  relPath: z.string().default(''),
  relPathTo: z.string().optional(),
  bytesBase64: z.string().optional(),
  ifMatch: z.string().nullable().optional(),
  createOnly: z.boolean().optional(),
  worktreeId: z.string().min(1).max(200).optional(),
  worktreePath: z.string().min(1).max(4096).optional(),
  sourcePath: z.string().min(1).max(4096).optional(),
  includeIgnored: z.boolean().optional(),
  depth: z.number().int().min(1).optional(),
  query: z.string().min(1).max(MAX_SEARCH_QUERY_CHARS).optional(),
  replacement: z.string().max(MAX_SEARCH_REPLACEMENT_CHARS).optional(),
  dryRun: z.boolean().optional(),
  targets: z
    .array(
      z.object({
        path: z.string().min(1),
        line: z.number().int().min(1).optional(),
        column: z.number().int().min(1).optional(),
        matchText: z.string().optional(),
      }),
    )
    .optional(),
  caseSensitive: z.boolean().optional(),
  wholeWord: z.boolean().optional(),
  regex: z.boolean().optional(),
  mask: z.string().max(MAX_SEARCH_MASK_CHARS).optional(),
  limit: z.number().int().min(1).max(MAX_SEARCH_LIMIT).optional(),
});
export type WorkerContentRequest = z.infer<typeof WorkerContentRequestSchema>;

export const WorkerHostBrowseRequestSchema = z.object({
  op: WorkerHostOpSchema,
  absolutePath: z.string().min(1),
});
export type WorkerHostBrowseRequest = z.infer<typeof WorkerHostBrowseRequestSchema>;

export const WorkerRequestSchema = z.discriminatedUnion('op', [
  WorkerContentRequestSchema,
  WorkerHostBrowseRequestSchema,
]);
export type WorkerRequest = z.infer<typeof WorkerRequestSchema>;

export function isWorkerContentPath(path: string): boolean {
  const pathname = path.includes('?') ? path.slice(0, path.indexOf('?')) : path;
  return pathname === WORKER_CONTENT_PATH;
}
