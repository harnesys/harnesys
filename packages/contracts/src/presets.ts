import { z } from 'zod';
import { AgentExposureSchema, AgentPresetBudgetSchema, ToolExposureSchema } from './agent.ts';
import { AgentPresetModeSchema, AgentToolOutputSchema } from './agent-preset-config.ts';
import { type BoardTransferBoard, BoardTransferBoardSchema } from './board-transfer.ts';
import {
  BoardStatusSchema,
  RuleConditionSchema,
  RuleNotifyActionSchema,
  RuleTriggerSchema,
  SetStatusActionSchema,
} from './boards.ts';
import { EntityColorSchema } from './entity-colors.ts';
import { PresetIdSchema } from './preset-id.ts';

export {
  type AgentPresetMode,
  AgentPresetModeSchema,
  type AgentToolOutput,
  AgentToolOutputSchema,
} from './agent-preset-config.ts';

export type { PresetId } from './preset-id.ts';

export const PRESET_ENVELOPE_MAX_BYTES = 512 * 1024;

export const PresetKindSchema = z.enum(['agent', 'team', 'board']);
export type PresetKind = z.infer<typeof PresetKindSchema>;

export const PresetOriginSchema = z.enum(['system', 'user', 'registry']);
export type PresetOrigin = z.infer<typeof PresetOriginSchema>;

export const SemverSchema = z.string().regex(/^\d+\.\d+\.\d+$/);
export type Semver = z.infer<typeof SemverSchema>;

export { PresetIdSchema };

export const AgentPresetBodySchema = z.object({
  name: z.string().trim().min(1),
  role: z.string().trim().min(1),
  instructions: z.string().trim().min(1),
  color: EntityColorSchema.optional(),
  skills: z.array(z.string()).optional(),
  tools: z.array(z.string().trim().min(1)).optional(),
  mcpServers: z.array(z.string()).optional(),
  budget: AgentPresetBudgetSchema.optional(),
  capabilities: z.record(z.string(), z.record(z.string(), z.unknown()).nullable()).optional(),
  permissions: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])).optional(),
  graph: z
    .object({
      nodes: z.record(z.string(), z.unknown()),
      edges: z.array(z.unknown()),
    })
    .optional(),
  modes: z.array(AgentPresetModeSchema).max(20).optional(),
  defaultModeId: z.string().trim().min(1).nullable().optional(),
  toolOutput: AgentToolOutputSchema.optional(),
  selfAdministrationEnabled: z.boolean().optional(),
  exposure: AgentExposureSchema.optional(),
  exposureDefault: ToolExposureSchema.optional(),
});
export type AgentPresetBody = z.infer<typeof AgentPresetBodySchema>;

export const TeamPresetRoleSchema = z.object({
  roleKey: z.string().trim().min(1),
  name: z.string().trim().min(1),
  agentRef: PresetIdSchema,
  budgetUsdDaily: z.number().nonnegative(),
  requiresModel: z.boolean(),
  capabilitiesExtra: z.array(z.string()).optional(),
});
export type TeamPresetRole = z.infer<typeof TeamPresetRoleSchema>;

export const PresetAssignRoleActionSchema = z.object({
  type: z.literal('assign_role'),
  roleKey: z.string().trim().min(1),
  executionProfileId: z.string().uuid().optional(),
});
export type PresetAssignRoleAction = z.infer<typeof PresetAssignRoleActionSchema>;

export const PresetAssignAgentActionSchema = z.object({
  type: z.literal('assign_agent'),
  roleKey: z.string().trim().min(1),
  executionProfileId: z.string().uuid().optional(),
});
export type PresetAssignAgentAction = z.infer<typeof PresetAssignAgentActionSchema>;

export const PresetNotifyOwnerActionSchema = z.object({
  type: z.literal('notify_owner'),
  text: z.string().trim().min(1).max(2000),
});
export type PresetNotifyOwnerAction = z.infer<typeof PresetNotifyOwnerActionSchema>;

export const PresetRuleActionSchema = z.discriminatedUnion('type', [
  PresetAssignRoleActionSchema,
  PresetAssignAgentActionSchema,
  SetStatusActionSchema,
  RuleNotifyActionSchema,
  PresetNotifyOwnerActionSchema,
]);
export type PresetRuleAction = z.infer<typeof PresetRuleActionSchema>;

export const PresetBoardRuleSchema = z.object({
  trigger: RuleTriggerSchema,
  conditions: z.array(RuleConditionSchema),
  actions: z.array(PresetRuleActionSchema).min(1),
  position: z.number().int().nonnegative(),
  enabled: z.boolean(),
});
export type PresetBoardRule = z.infer<typeof PresetBoardRuleSchema>;

export const TeamPresetBoardSchema = z.object({
  name: z.string().trim().min(1).optional(),
  description: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  color: z.string().trim().optional(),
  statuses: z.array(BoardStatusSchema).min(2),
  rules: z.array(PresetBoardRuleSchema),
});
export type TeamPresetBoard = z.infer<typeof TeamPresetBoardSchema>;

export const TeamPresetDigestSchema = z.object({
  cronDefault: z.string().trim().min(1),
  roleKey: z.string().trim().min(1),
  detail: z.string().trim().min(1),
});
export type TeamPresetDigest = z.infer<typeof TeamPresetDigestSchema>;

export const TeamPresetBodySchema = z.object({
  roles: z.array(TeamPresetRoleSchema).min(1),
  board: TeamPresetBoardSchema,
  digest: TeamPresetDigestSchema,
});
export type TeamPresetBody = z.infer<typeof TeamPresetBodySchema>;

export type BoardPresetBody = BoardTransferBoard;
export const BoardPresetBodySchema = BoardTransferBoardSchema;

export const AgentCatalogItemSchema = z.object({
  kind: z.literal('agent'),
  id: PresetIdSchema,
  origin: PresetOriginSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  author: z.string().optional(),
  tags: z.array(z.string()),
  installedFrom: z.string().optional(),
  role: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type AgentCatalogItem = z.infer<typeof AgentCatalogItemSchema>;

export const TeamCatalogItemSchema = z.object({
  kind: z.literal('team'),
  id: PresetIdSchema,
  origin: PresetOriginSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  author: z.string().optional(),
  tags: z.array(z.string()),
  installedFrom: z.string().optional(),
  roles: z.array(z.object({ roleKey: z.string(), name: z.string() })),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type TeamCatalogItem = z.infer<typeof TeamCatalogItemSchema>;

export const BoardCatalogItemSchema = z.object({
  kind: z.literal('board'),
  id: PresetIdSchema,
  origin: PresetOriginSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  author: z.string().optional(),
  tags: z.array(z.string()),
  installedFrom: z.string().optional(),
  statusCount: z.number().int().nonnegative(),
  ruleCount: z.number().int().nonnegative(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type BoardCatalogItem = z.infer<typeof BoardCatalogItemSchema>;

export const CatalogItemSchema = z.discriminatedUnion('kind', [
  AgentCatalogItemSchema,
  TeamCatalogItemSchema,
  BoardCatalogItemSchema,
]);
export type CatalogItem = z.infer<typeof CatalogItemSchema>;

export const AgentPresetDetailSchema = AgentCatalogItemSchema.extend({
  body: AgentPresetBodySchema,
});
export type AgentPresetDetail = z.infer<typeof AgentPresetDetailSchema>;

export const TeamPresetDetailSchema = TeamCatalogItemSchema.extend({
  body: TeamPresetBodySchema,
});
export type TeamPresetDetail = z.infer<typeof TeamPresetDetailSchema>;

export const BoardPresetDetailSchema = BoardCatalogItemSchema.extend({
  body: BoardPresetBodySchema,
});
export type BoardPresetDetail = z.infer<typeof BoardPresetDetailSchema>;

export const PresetDetailSchema = z.discriminatedUnion('kind', [
  AgentPresetDetailSchema,
  TeamPresetDetailSchema,
  BoardPresetDetailSchema,
]);
export type PresetDetail = z.infer<typeof PresetDetailSchema>;

export const SaveAgentPresetBodySchema = z.object({
  kind: z.literal('agent'),
  id: PresetIdSchema,
  name: z.string().trim().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  version: SemverSchema.optional(),
  body: AgentPresetBodySchema,
});
export type SaveAgentPresetBody = z.infer<typeof SaveAgentPresetBodySchema>;

export const SaveTeamPresetBodySchema = z.object({
  kind: z.literal('team'),
  id: PresetIdSchema,
  name: z.string().trim().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  version: SemverSchema.optional(),
  body: TeamPresetBodySchema,
});
export type SaveTeamPresetBody = z.infer<typeof SaveTeamPresetBodySchema>;

export const SaveBoardPresetBodySchema = z.object({
  kind: z.literal('board'),
  id: PresetIdSchema,
  name: z.string().trim().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  version: SemverSchema.optional(),
  body: BoardPresetBodySchema,
});
export type SaveBoardPresetBody = z.infer<typeof SaveBoardPresetBodySchema>;

export const SavePresetBodySchema = z.discriminatedUnion('kind', [
  SaveAgentPresetBodySchema,
  SaveTeamPresetBodySchema,
  SaveBoardPresetBodySchema,
]);
export type SavePresetBody = z.infer<typeof SavePresetBodySchema>;

export const ListPresetsQuerySchema = z.object({
  kind: PresetKindSchema.optional(),
  origin: PresetOriginSchema.optional(),
  expand: z.literal('body').optional(),
});
export type ListPresetsQuery = z.infer<typeof ListPresetsQuerySchema>;

export const ListPresetsResponseSchema = z.object({
  items: z.array(CatalogItemSchema),
});
export type ListPresetsResponse = z.infer<typeof ListPresetsResponseSchema>;

export const ListPresetDetailsResponseSchema = z.object({
  items: z.array(PresetDetailSchema),
});
export type ListPresetDetailsResponse = z.infer<typeof ListPresetDetailsResponseSchema>;

export const EnvelopeAgentSchema = z.object({
  kind: z.literal('agent'),
  id: PresetIdSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  body: AgentPresetBodySchema,
});
export type EnvelopeAgent = z.infer<typeof EnvelopeAgentSchema>;

export const EnvelopeTeamSchema = z.object({
  kind: z.literal('team'),
  id: PresetIdSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  body: TeamPresetBodySchema,
});
export type EnvelopeTeam = z.infer<typeof EnvelopeTeamSchema>;

export const EnvelopeBoardSchema = z.object({
  kind: z.literal('board'),
  id: PresetIdSchema,
  version: SemverSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
  body: BoardPresetBodySchema,
});
export type EnvelopeBoard = z.infer<typeof EnvelopeBoardSchema>;

export const EnvelopePresetSchema = z.discriminatedUnion('kind', [
  EnvelopeAgentSchema,
  EnvelopeTeamSchema,
  EnvelopeBoardSchema,
]);
export type EnvelopePreset = z.infer<typeof EnvelopePresetSchema>;

export const PresetManifestSchema = z.object({
  id: PresetIdSchema,
  version: SemverSchema,
  kind: PresetKindSchema,
  name: z.string().min(1),
  description: z.string().optional(),
  author: z.object({ name: z.string().min(1) }).optional(),
  tags: z.array(z.string()),
  harnesysRange: z.string().optional(),
});
export type PresetManifest = z.infer<typeof PresetManifestSchema>;

export const PresetEnvelopeSchema = z.object({
  formatVersion: z.literal(1),
  manifest: PresetManifestSchema,
  presets: z.array(EnvelopePresetSchema).min(1),
});
export type PresetEnvelope = z.infer<typeof PresetEnvelopeSchema>;

export const ImportPresetsBodySchema = z.object({
  envelope: PresetEnvelopeSchema,
});
export type ImportPresetsBody = z.infer<typeof ImportPresetsBodySchema>;

export const ImportPresetsResponseSchema = z.object({
  items: z.array(CatalogItemSchema),
});
export type ImportPresetsResponse = z.infer<typeof ImportPresetsResponseSchema>;
