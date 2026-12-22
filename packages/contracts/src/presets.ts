import { z } from 'zod';
import { AgentPresetBodySchema } from './agent-bundle.ts';
import { type BoardTransferBoard, BoardTransferBoardSchema } from './board-transfer.ts';
import {
  RuleConditionSchema,
  RuleNotifyActionSchema,
  RuleTriggerSchema,
  SetStatusActionSchema,
} from './boards.ts';
import { PresetIdSchema, SemverSchema } from './preset-id.ts';

export {
  PRESET_ID_PATTERN,
  PRESET_SLUG_PATTERN,
  type PresetId,
  PresetIdSchema,
  type PresetSlug,
  PresetSlugSchema,
  type Semver,
  SemverSchema,
} from './preset-id.ts';

export const PresetKindSchema = z.enum(['agent', 'board']);
export type PresetKind = z.infer<typeof PresetKindSchema>;

export const PresetOriginSchema = z.enum(['system', 'user', 'registry']);
export type PresetOrigin = z.infer<typeof PresetOriginSchema>;

export const PresetRuleActionSchema = z.discriminatedUnion('type', [
  SetStatusActionSchema,
  RuleNotifyActionSchema,
  z.object({
    type: z.literal('assign_role'),
    roleKey: z.string().trim().min(1),
    executionProfileId: z.string().uuid().optional(),
  }),
  z.object({
    type: z.literal('assign_agent'),
    roleKey: z.string().trim().min(1),
    executionProfileId: z.string().uuid().optional(),
  }),
  z.object({
    type: z.literal('notify_owner'),
    text: z.string().trim().min(1).max(2000),
  }),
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
  BoardCatalogItemSchema,
]);
export type CatalogItem = z.infer<typeof CatalogItemSchema>;

export const AgentPresetDetailSchema = AgentCatalogItemSchema.extend({
  body: AgentPresetBodySchema,
});
export type AgentPresetDetail = z.infer<typeof AgentPresetDetailSchema>;

export const BoardPresetDetailSchema = BoardCatalogItemSchema.extend({
  body: BoardPresetBodySchema,
});
export type BoardPresetDetail = z.infer<typeof BoardPresetDetailSchema>;

export const PresetDetailSchema = z.discriminatedUnion('kind', [
  AgentPresetDetailSchema,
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

export const BOARD_PRESET_FORMAT_VERSION = 1;
export const BOARD_PRESET_KIND = 'harnesys.board-preset';

export const BoardPresetExportSchema = z.object({
  formatVersion: z.literal(BOARD_PRESET_FORMAT_VERSION),
  kind: z.literal(BOARD_PRESET_KIND),
  id: PresetIdSchema,
  version: SemverSchema,
  name: z.string().trim().min(1),
  description: z.string().optional(),
  author: z.string().optional(),
  tags: z.array(z.string()).default([]),
  body: BoardPresetBodySchema,
});
export type BoardPresetExport = z.infer<typeof BoardPresetExportSchema>;

export const ImportPresetsResponseSchema = z.object({
  items: z.array(CatalogItemSchema),
});
export type ImportPresetsResponse = z.infer<typeof ImportPresetsResponseSchema>;
