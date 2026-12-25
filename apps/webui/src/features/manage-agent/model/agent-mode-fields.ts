import { type AgentMode, DEFAULT_MODE_ID, MODE_ID_RE } from '@harnesys/studio-shared';
import { z } from 'zod';
import { toolPermissionsOf } from '@/shared/lib/tool-policy';
import {
  ModeDisabledToolsSchema,
  ModeToolExposureSchema,
  PackAssignmentSchema,
} from './draft-overrides';

const ModeToolsSchema = z.array(z.string().trim().min(1)).max(128);
export const MODE_INSTRUCTIONS_MAX = 6000;
export const agentModeSchema = z.object({
  id: z.string().regex(MODE_ID_RE, 'lowercase letters, digits, dash').max(48),
  name: z.string().trim().min(1, 'Name required').max(80),
  description: z.string().max(200),
  instructions: z.string().max(MODE_INSTRUCTIONS_MAX, `Max ${MODE_INSTRUCTIONS_MAX} characters`),
  skills: z.array(z.string()),
  tools: ModeToolsSchema.nullable(),
  packs: z.record(z.string(), PackAssignmentSchema),
  disabledTools: ModeDisabledToolsSchema,
  exposure: ModeToolExposureSchema,
  permissions: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])),
});
export type AgentModeFields = z.infer<typeof agentModeSchema>;
export const agentModesSchema = z.array(agentModeSchema).superRefine((modes, ctx) => {
  const seen = new Set<string>();
  modes.forEach((mode, index) => {
    if (mode.id === DEFAULT_MODE_ID) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'id "default" is reserved' });
    }
    if (seen.has(mode.id)) {
      ctx.addIssue({ code: 'custom', path: [index, 'id'], message: 'Duplicate mode id' });
    }
    seen.add(mode.id);
  });
});
export function modeToFields(mode: AgentMode): AgentModeFields {
  return {
    id: mode.id,
    name: mode.name,
    description: mode.description ?? '',
    instructions: mode.instructions ?? '',
    skills: [...(mode.skills ?? [])],
    tools: mode.tools === undefined ? null : [...mode.tools],
    packs: { ...(mode.packs ?? {}) },
    disabledTools: [...(mode.disabledTools ?? [])],
    exposure: { ...(mode.exposure ?? {}) },
    permissions: toolPermissionsOf(mode.permissions),
  };
}
export function fieldsToMode(fields: AgentModeFields): AgentMode {
  const permissions = toolPermissionsOf(fields.permissions);
  return {
    id: fields.id,
    name: fields.name.trim(),
    ...(fields.description.trim() ? { description: fields.description.trim() } : {}),
    ...(fields.instructions.trim() ? { instructions: fields.instructions.trim() } : {}),
    ...(fields.skills.length ? { skills: [...fields.skills] } : {}),
    ...(fields.tools !== null ? { tools: [...fields.tools] } : {}),
    ...(Object.keys(fields.packs).length ? { packs: { ...fields.packs } } : {}),
    ...(fields.disabledTools.length ? { disabledTools: [...fields.disabledTools] } : {}),
    ...(Object.keys(fields.exposure).length ? { exposure: { ...fields.exposure } } : {}),
    ...(Object.keys(permissions).length ? { permissions: { ...permissions } } : {}),
  };
}
export function blankModeFields(): AgentModeFields {
  return modeToFields({ id: '', name: '' });
}
