import { z } from 'zod';

export const EvalBenchChangeKindSchema = z.enum([
  'bench.updated',
  'bench.reset',
  'bench.deleted',
  'participant.updated',
  'run.updated',
  'trial.updated',
  'verdict.updated',
  'score.updated',
]);
export type EvalBenchChangeKind = z.infer<typeof EvalBenchChangeKindSchema>;
export const EvalBenchChangeSchema = z.object({
  benchId: z.string().uuid(),
  kind: EvalBenchChangeKindSchema,
  at: z.string().min(1),
  participantId: z.string().uuid().optional(),
  runId: z.string().uuid().optional(),
  trialId: z.string().uuid().optional(),
});
export type EvalBenchChange = z.infer<typeof EvalBenchChangeSchema>;
