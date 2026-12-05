import { z } from 'zod';
import { AgentPresetBudgetSchema, AgentSourceLevelSchema } from './agent.ts';
import { BoardStatusSchema } from './boards.ts';
import { DepartmentKindSchema, DepartmentMemberRoleSchema } from './department.ts';
import { EntityColorSchema } from './entity-colors.ts';
import { EscalationEventKindSchema, EscalationStepInputSchema } from './escalation.ts';
import { PresetIdSchema } from './preset-id.ts';
import { PresetBoardRuleSchema } from './presets.ts';

export const TEAM_BOOTSTRAP_MAX_UNITS = 20;
export const TEAM_BOOTSTRAP_MAX_AGENTS = 20;
export const TEAM_BOOTSTRAP_MAX_BOARD_RULES = 50;
export const TEAM_BOOTSTRAP_MAX_POLICIES = 10;
export const TEAM_BOOTSTRAP_MAX_POLICY_STEPS = 10;
export const TEAM_BOOTSTRAP_MAX_DEPTH = 20;
export const TEAM_BOOTSTRAP_MIN_IDEMPOTENCY_KEY = 8;
export const TEAM_BOOTSTRAP_MAX_IDEMPOTENCY_KEY = 128;

const BootstrapKeySchema = z.string().trim().min(1);
const BootstrapRefKeySchema = z.string().trim().min(1);

export const TeamBootstrapUnitRefSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('new'), key: BootstrapRefKeySchema }).strict(),
  z.object({ kind: z.literal('existing'), departmentId: z.string().uuid() }).strict(),
]);
export type TeamBootstrapUnitRef = z.infer<typeof TeamBootstrapUnitRefSchema>;

export const TeamBootstrapUnitInputSchema = z.object({
  key: BootstrapKeySchema,
  name: z.string().trim().min(1),
  kind: DepartmentKindSchema.default('department'),
  description: z.string().optional(),
  parent: TeamBootstrapUnitRefSchema.optional(),
  leadAgentKey: BootstrapRefKeySchema.optional(),
  leadActorId: z.string().uuid().nullable().optional(),
});
export type TeamBootstrapUnitInput = z.infer<typeof TeamBootstrapUnitInputSchema>;

export const TeamBootstrapGraphSchema = z.object({
  nodes: z.record(z.string(), z.unknown()),
  edges: z.array(z.unknown()),
});
export type TeamBootstrapGraph = z.infer<typeof TeamBootstrapGraphSchema>;

export const TeamBootstrapPacksSchema = z.record(
  z.string(),
  z.record(z.string(), z.unknown()).nullable(),
);
export type TeamBootstrapPacks = z.infer<typeof TeamBootstrapPacksSchema>;

const teamBootstrapAgentFields = {
  key: BootstrapKeySchema,
  presetId: PresetIdSchema.optional(),
  name: z.string().trim().min(1).optional(),
  role: z.string().trim().min(1).optional(),
  instructions: z.string().trim().min(1).optional(),
  ownerActorId: z.string().uuid().nullable().optional(),
  unit: TeamBootstrapUnitRefSchema.optional(),
  unitRole: DepartmentMemberRoleSchema.default('member'),
  isPrimary: z.boolean().default(true),
  budgetUsdDaily: z.number().nonnegative().nullable().optional(),
  sharedSourceIds: z.array(z.string().trim().min(1)).optional(),
  sourceLevels: z.record(z.string(), AgentSourceLevelSchema).optional(),
  skills: z.array(z.string()).optional(),
  mcpServers: z.array(z.string()).optional(),
  tools: z.array(z.string().trim().min(1)).optional(),
  budget: AgentPresetBudgetSchema.optional(),
  graph: TeamBootstrapGraphSchema.optional(),
  permissions: z.record(z.string(), z.enum(['allow', 'ask', 'deny'])).optional(),
  color: EntityColorSchema.optional(),
};

interface TeamBootstrapAgentGuard {
  presetId?: string;
  name?: string;
  role?: string;
  instructions?: string;
}

function assertPresetOrFields(value: TeamBootstrapAgentGuard, ctx: z.RefinementCtx): void {
  if (value.presetId !== undefined) {
    return;
  }
  for (const field of ['name', 'role', 'instructions'] as const) {
    if (value[field] === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: [field],
        message: `${field} is required when presetId is omitted`,
      });
    }
  }
}

export const TeamBootstrapAgentInputSchema = z
  .object({ ...teamBootstrapAgentFields, packs: TeamBootstrapPacksSchema.optional() })
  .superRefine(assertPresetOrFields);
export type TeamBootstrapAgentInput = z.infer<typeof TeamBootstrapAgentInputSchema>;

export const TeamBootstrapBoardSchema = z.object({
  name: z.string().trim().min(1),
  description: z.string().trim().optional(),
  icon: z.string().trim().optional(),
  color: z.string().trim().optional(),
  unit: TeamBootstrapUnitRefSchema.optional(),
  statuses: z.array(BoardStatusSchema).min(2).max(20),
  rules: z.array(PresetBoardRuleSchema).max(TEAM_BOOTSTRAP_MAX_BOARD_RULES),
});
export type TeamBootstrapBoard = z.infer<typeof TeamBootstrapBoardSchema>;

export const TeamBootstrapPolicyInputSchema = z.object({
  key: BootstrapKeySchema,
  name: z.string().trim().min(1),
  event: EscalationEventKindSchema,
  unit: TeamBootstrapUnitRefSchema,
  enabled: z.boolean().default(true),
  steps: z.array(EscalationStepInputSchema).min(1).max(TEAM_BOOTSTRAP_MAX_POLICY_STEPS),
});
export type TeamBootstrapPolicyInput = z.infer<typeof TeamBootstrapPolicyInputSchema>;

export const TeamBootstrapBodySchema = z.object({
  idempotencyKey: z
    .string()
    .trim()
    .min(TEAM_BOOTSTRAP_MIN_IDEMPOTENCY_KEY)
    .max(TEAM_BOOTSTRAP_MAX_IDEMPOTENCY_KEY),
  name: z.string().trim().min(1),
  defaultOwnerActorId: z.string().uuid().nullable().optional(),
  units: z.array(TeamBootstrapUnitInputSchema).max(TEAM_BOOTSTRAP_MAX_UNITS).default([]),
  agents: z.array(TeamBootstrapAgentInputSchema).min(1).max(TEAM_BOOTSTRAP_MAX_AGENTS),
  board: TeamBootstrapBoardSchema,
  escalationPolicies: z
    .array(TeamBootstrapPolicyInputSchema)
    .max(TEAM_BOOTSTRAP_MAX_POLICIES)
    .default([]),
});
export type TeamBootstrapBody = z.infer<typeof TeamBootstrapBodySchema>;

export const TeamBootstrapToolBodySchema = TeamBootstrapBodySchema.extend({
  agents: z
    .array(z.object(teamBootstrapAgentFields).superRefine(assertPresetOrFields))
    .min(1)
    .max(TEAM_BOOTSTRAP_MAX_AGENTS),
});
export type TeamBootstrapToolBody = z.infer<typeof TeamBootstrapToolBodySchema>;

export const TeamBootstrapModeSchema = z.enum(['applied', 'replayed']);
export type TeamBootstrapMode = z.infer<typeof TeamBootstrapModeSchema>;

export const TeamBootstrapUnitResultSchema = z.object({
  key: z.string().min(1),
  id: z.string().uuid(),
  name: z.string().min(1),
});
export type TeamBootstrapUnitResult = z.infer<typeof TeamBootstrapUnitResultSchema>;

export const TeamBootstrapAgentResultSchema = z.object({
  key: z.string().min(1),
  id: z.string().uuid(),
  name: z.string().min(1),
  actorId: z.string().uuid(),
});
export type TeamBootstrapAgentResult = z.infer<typeof TeamBootstrapAgentResultSchema>;

export const TeamBootstrapBoardResultSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
});
export type TeamBootstrapBoardResult = z.infer<typeof TeamBootstrapBoardResultSchema>;

export const TeamBootstrapPolicyResultSchema = z.object({
  key: z.string().min(1),
  id: z.string().uuid(),
  name: z.string().min(1),
});
export type TeamBootstrapPolicyResult = z.infer<typeof TeamBootstrapPolicyResultSchema>;

export const TeamBootstrapResultSchema = z.object({
  idempotencyKey: z.string().min(1),
  teamName: z.string().min(1),
  mode: TeamBootstrapModeSchema,
  units: z.array(TeamBootstrapUnitResultSchema),
  agents: z.array(TeamBootstrapAgentResultSchema),
  board: TeamBootstrapBoardResultSchema,
  policies: z.array(TeamBootstrapPolicyResultSchema),
  warnings: z.array(z.string()),
  createdAt: z.string().min(1),
});
export type TeamBootstrapResult = z.infer<typeof TeamBootstrapResultSchema>;
