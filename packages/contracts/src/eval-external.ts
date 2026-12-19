import { z } from 'zod';

export const EvalExternalUnavailableReasonSchema = z.enum([
  'binary_missing',
  'auth_missing',
  'version_unsupported',
]);
export type EvalExternalUnavailableReason = z.infer<typeof EvalExternalUnavailableReasonSchema>;
export const EvalExternalRunnerInfoSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  available: z.boolean(),
  unavailableReason: EvalExternalUnavailableReasonSchema.optional(),
  minimumVersion: z.string().min(1).optional(),
  installedVersion: z.string().min(1).optional(),
});
export type EvalExternalRunnerInfo = z.infer<typeof EvalExternalRunnerInfoSchema>;
export const EvalRunnerModelInfoSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  provider: z.string().min(1).optional(),
  providerLabel: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  variants: z.array(z.string().min(1)).optional(),
  efforts: z.array(z.string().min(1)).optional(),
  default: z.boolean().optional(),
});
export type EvalRunnerModelInfo = z.infer<typeof EvalRunnerModelInfoSchema>;
export const EvalRunnerModelsResponseSchema = z.object({
  runnerId: z.string().min(1),
  supported: z.boolean(),
  models: z.array(EvalRunnerModelInfoSchema),
  reason: z.string().optional(),
});
export type EvalRunnerModelsResponse = z.infer<typeof EvalRunnerModelsResponseSchema>;
export const EVAL_EXTERNAL_OPTION_MAX_CHARS = 128;
export const EvalExternalModelSchema = z
  .string()
  .trim()
  .min(1)
  .max(EVAL_EXTERNAL_OPTION_MAX_CHARS)
  .regex(/^[^\p{Cc}\s]+$/u, 'invalid_model');
export const EvalExternalEffortSchema = z
  .string()
  .trim()
  .min(1)
  .max(EVAL_EXTERNAL_OPTION_MAX_CHARS)
  .regex(/^[A-Za-z0-9._/-]+$/, 'invalid_effort');
export const EvalExternalVariantSchema = z
  .string()
  .trim()
  .min(1)
  .max(EVAL_EXTERNAL_OPTION_MAX_CHARS)
  .regex(/^[^\p{Cc}\s]+$/u, 'invalid_variant');
export const EvalParticipantTargetSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('agent'), agentId: z.string().uuid() }),
  z.object({
    kind: z.literal('external'),
    runnerId: z.string().min(1).max(64),
    model: EvalExternalModelSchema.optional(),
    effort: EvalExternalEffortSchema.optional(),
    variant: EvalExternalVariantSchema.optional(),
  }),
  z.object({ kind: z.literal('variant'), variantId: z.string().uuid() }),
]);
export type EvalParticipantTarget = z.infer<typeof EvalParticipantTargetSchema>;

export const AddEvalParticipantBodySchema = z
  .object({
    target: EvalParticipantTargetSchema,
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type AddEvalParticipantBody = z.infer<typeof AddEvalParticipantBodySchema>;
export const UpdateEvalParticipantBodySchema = z
  .object({
    target: EvalParticipantTargetSchema,
    label: z.string().trim().min(1).max(120).optional(),
  })
  .strict();
export type UpdateEvalParticipantBody = z.infer<typeof UpdateEvalParticipantBodySchema>;
