import { z } from 'zod';
import { MaterializationStateSchema } from './source.ts';

export const SourceLocationQuerySchema = z.object({
  hostId: z.string().uuid().optional(),
});
export type SourceLocationQuery = z.infer<typeof SourceLocationQuerySchema>;

export const SourceLocationResponseSchema = z.object({
  path: z.string().min(1).nullable(),
  pathKind: z.enum(['local', 'remote']).nullable(),
  state: MaterializationStateSchema,
  primaryWorktreeId: z.string().min(1).nullable(),
});
export type SourceLocationResponse = z.infer<typeof SourceLocationResponseSchema>;
