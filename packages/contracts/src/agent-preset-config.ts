import { z } from 'zod';
import { ToolExposureSchema } from './agent.ts';
import {
  DEFAULT_MODE_ID,
  MODE_ID_RE,
  ModeDisabledToolsSchema,
  ModeExposureMapSchema,
  ModeOpPermissionsSchema,
  ModeToolsSchema,
  PackAssignmentSchema,
} from './mode-presets.ts';

export const AgentPresetModeSchema = z.object({
  id: z
    .string()
    .regex(MODE_ID_RE, 'mode id must use lowercase letters, digits, dash or underscore')
    .refine((id) => id !== DEFAULT_MODE_ID, {
      message: 'mode id "default" is reserved',
    }),
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(200).optional(),
  instructions: z.string().max(6000).optional(),
  skills: z.array(z.string().trim().min(1)).max(32).optional(),
  tools: ModeToolsSchema.optional(),
  packs: z.record(z.string(), PackAssignmentSchema).optional(),
  disabledTools: ModeDisabledToolsSchema.optional(),
  exposure: ModeExposureMapSchema.optional(),
  exposureDefault: ToolExposureSchema.optional(),
  permissions: ModeOpPermissionsSchema.optional(),
});
export type AgentPresetMode = z.infer<typeof AgentPresetModeSchema>;

export const AgentToolOutputSchema = z.object({
  maxChars: z.number().int().positive().optional(),
  headChars: z.number().int().positive().optional(),
  tailChars: z.number().int().positive().optional(),
  redactSecrets: z.boolean().optional(),
});
export type AgentToolOutput = z.infer<typeof AgentToolOutputSchema>;
