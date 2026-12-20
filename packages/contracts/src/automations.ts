import { z } from 'zod';
import { OrgIdSchema } from './org-machine.ts';
import { PLATFORM_TRIGGER_OWNER } from './platform-trigger.ts';

export const AutomationStatusSchema = z.enum(['active', 'paused', 'failed']);
export type AutomationStatus = z.infer<typeof AutomationStatusSchema>;

export const AutomationConnectionSchema = z.object({
  required: z.boolean(),
  connected: z.boolean(),
  label: z.string().optional(),
  detail: z.string().optional(),
});
export type AutomationConnection = z.infer<typeof AutomationConnectionSchema>;

export const AutomationSourceSchema = z.enum(['core', 'integration', 'addon']);
export type AutomationSource = z.infer<typeof AutomationSourceSchema>;

export function automationTargetKindOf(kind: unknown): 'thread' | 'script' | 'notify' | 'workflow' {
  if (kind === 'notify') {
    return 'notify';
  }
  if (kind === 'script') {
    return 'script';
  }
  if (kind === 'workflow') {
    return 'workflow';
  }
  return 'thread';
}

/**
 * Stable AutomationKind id: bare descriptor kind for the platform owner,
 * `<addonId>.<kind>` for add-on contributions.
 */
export function globalTriggerKind(addonId: string, kind: string): string {
  return addonId === PLATFORM_TRIGGER_OWNER ? kind : `${addonId}.${kind}`;
}

export const AutomationItemSchema = z.object({
  id: z.string().min(1),
  orgId: OrgIdSchema,
  integrationId: z.string().min(1),
  kind: z.string().min(1),
  source: AutomationSourceSchema.default('integration'),
  label: z.string().min(1),
  description: z.string().default(''),
  status: AutomationStatusSchema,
  running: z.boolean().default(false),
  threadId: z.string().uuid().nullable().default(null),
  targetAgentId: z.string().uuid().nullable().default(null),
  targetKind: z.enum(['thread', 'script', 'notify', 'workflow']).optional(),
  channel: z.string().nullable().optional(),
  connection: AutomationConnectionSchema,
  meta: z.record(z.string(), z.string()).default({}),
  availableAt: z.string().nullable().default(null),
  archivedAt: z.string().nullable().default(null),
  updatedAt: z.string().min(1),
});
export type AutomationItem = z.infer<typeof AutomationItemSchema>;

export const ListAutomationsResponseSchema = z.object({
  items: z.array(AutomationItemSchema),
});
export type ListAutomationsResponse = z.infer<typeof ListAutomationsResponseSchema>;

export const AutomationKindSchema = z.object({
  kind: z.string().min(1),
  integrationId: z.string().min(1),
  source: AutomationSourceSchema.default('integration'),
  label: z.string().min(1),
  description: z.string().default(''),
  icon: z.string().default('zap'),
  /** Brand color as `#RRGGBB` (addon/integration identity); empty = platform default. */
  color: z.string().default(''),
  requiresConnection: z.boolean().default(false),
  connected: z.boolean().default(true),
});
export type AutomationKind = z.infer<typeof AutomationKindSchema>;

export const ListAutomationKindsResponseSchema = z.object({
  items: z.array(AutomationKindSchema),
});
export type ListAutomationKindsResponse = z.infer<typeof ListAutomationKindsResponseSchema>;
