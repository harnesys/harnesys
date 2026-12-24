import { z } from 'zod';
import { SemanticScopeSchema } from './memory.ts';

const EvalTimestampSchema = z.string().min(1);

export const EvalMemorySnapshotFactSchema = z
  .object({
    key: z.string().min(1).optional(),
    text: z.string(),
    scope: SemanticScopeSchema,
  })
  .strict();
export type EvalMemorySnapshotFact = z.infer<typeof EvalMemorySnapshotFactSchema>;

export const EvalStreamMemorySnapshotSchema = z
  .object({
    type: z.literal('memory.snapshot'),
    capturedAt: EvalTimestampSchema,
    facts: z.array(EvalMemorySnapshotFactSchema),
    afterTurn: z.number().int().positive().optional(),
  })
  .strict();
export type EvalStreamMemorySnapshot = z.infer<typeof EvalStreamMemorySnapshotSchema>;
