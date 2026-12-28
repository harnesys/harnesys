import { z } from 'zod';

export const HarnessDriverUnavailableReasonSchema = z.enum([
  'binary_missing',
  'auth_missing',
  'version_unsupported',
  'failed',
]);
export type HarnessDriverUnavailableReason = z.infer<typeof HarnessDriverUnavailableReasonSchema>;

export const HarnessDriverModeSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1).optional(),
});
export type HarnessDriverMode = z.infer<typeof HarnessDriverModeSchema>;

export const HarnessDriverOptionChoiceSchema = z.object({
  value: z.string(),
  label: z.string().min(1),
  description: z.string().min(1).optional(),
});
export type HarnessDriverOptionChoice = z.infer<typeof HarnessDriverOptionChoiceSchema>;

export const HarnessDriverOptionFieldSchema = z.object({
  key: z.string().min(1),
  label: z.string().min(1),
  type: z.enum(['text', 'select', 'boolean', 'string-list']),
  description: z.string().min(1).optional(),
  placeholder: z.string().optional(),
  choices: z.array(HarnessDriverOptionChoiceSchema).optional(),
  defaultValue: z.unknown().optional(),
});
export type HarnessDriverOptionField = z.infer<typeof HarnessDriverOptionFieldSchema>;

export const HarnessBuiltinToolControlSchema = z.enum(['full', 'partial', 'none']);
export type HarnessBuiltinToolControl = z.infer<typeof HarnessBuiltinToolControlSchema>;

export const HarnessBuiltinToolSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string().min(1).optional(),
  /** Harnesys tool names that cover the same capability as this native tool. */
  overlaps: z.array(z.string().min(1)).optional(),
  /** False when the driver cannot disable or select this native tool. */
  toggleable: z.boolean().optional(),
});
export type HarnessBuiltinTool = z.infer<typeof HarnessBuiltinToolSchema>;

export const HarnessDriverInfoSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  available: z.boolean(),
  unavailableReason: HarnessDriverUnavailableReasonSchema.optional(),
  minimumVersion: z.string().min(1).optional(),
  installedVersion: z.string().min(1).optional(),
  supportsEffort: z.boolean(),
  modes: z.array(HarnessDriverModeSchema).optional(),
  options: z.array(HarnessDriverOptionFieldSchema),
  modelsSupported: z.boolean(),
  modelsUnavailableReason: z.string().min(1).optional(),
  hint: z.string().min(1).optional(),
  builtinToolControl: HarnessBuiltinToolControlSchema.optional(),
  builtinTools: z.array(HarnessBuiltinToolSchema).optional(),
  builtinToolNote: z.string().min(1).optional(),
});
export type HarnessDriverInfo = z.infer<typeof HarnessDriverInfoSchema>;

export const HarnessDriversResponseSchema = z.object({
  drivers: z.array(HarnessDriverInfoSchema),
});
export type HarnessDriversResponse = z.infer<typeof HarnessDriversResponseSchema>;

export const HarnessModelInfoSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  provider: z.string().min(1).optional(),
  providerLabel: z.string().min(1).optional(),
  model: z.string().min(1).optional(),
  efforts: z.array(z.string().min(1)).optional(),
  defaultEffort: z.string().min(1).optional(),
  variants: z.array(z.string().min(1)).optional(),
  default: z.boolean().optional(),
});
export type HarnessModelInfo = z.infer<typeof HarnessModelInfoSchema>;

export const HarnessDriverModelsResponseSchema = z.object({
  driverId: z.string().min(1),
  supported: z.boolean(),
  models: z.array(HarnessModelInfoSchema),
  defaultModelId: z.string().min(1).optional(),
  reason: z.string().min(1).optional(),
});
export type HarnessDriverModelsResponse = z.infer<typeof HarnessDriverModelsResponseSchema>;
