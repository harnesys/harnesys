import { z } from 'zod';
import { EvalJsonValueSchema, EvalLabTimestampSchema } from './eval-lab-base.ts';

export const EVAL_TRACE_MAX_TOOL_CALLS = 100;
export const EVAL_TRACE_MAX_MEMORY_NOTES = 40;

export const EvalTrialToolCallSchema = z
  .object({
    toolCallId: z.string().min(1),
    name: z.string().min(1),
    startedSeq: z.number().int().positive(),
    completedSeq: z.number().int().positive().nullable(),
    at: EvalLabTimestampSchema,
    args: EvalJsonValueSchema.nullable(),
    ok: z.boolean().nullable(),
    result: EvalJsonValueSchema.nullable(),
    error: z.string().nullable(),
    caseId: z.string().min(1).optional(),
    repeatIndex: z.number().int().positive().optional(),
  })
  .strict();
export type EvalTrialToolCall = z.infer<typeof EvalTrialToolCallSchema>;

export const EvalTrialMemoryNoteSchema = z
  .object({
    seq: z.number().int().positive(),
    at: EvalLabTimestampSchema,
    kind: z.string().min(1),
    tag: z.string().min(1).nullable(),
    facts: z.array(z.string()),
    text: z.string(),
    hash: z.string().min(1),
    supersedes: z.boolean(),
    caseId: z.string().min(1).optional(),
    repeatIndex: z.number().int().positive().optional(),
  })
  .strict();
export type EvalTrialMemoryNote = z.infer<typeof EvalTrialMemoryNoteSchema>;
