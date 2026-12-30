import { z } from 'zod';
import { AgentPublicSchema } from './agent.ts';
import { AutoModeSettingsSchema, DEFAULT_AUTO_MODE_SETTINGS } from './auto-mode.ts';
import { FileRulePublicSchema } from './file-access.ts';
import { OrgIdSchema } from './org-machine.ts';
import { OrgSettingsSchema } from './org-settings.ts';
import { SourceSchema } from './source.ts';
import { RepositoryWorktreeStateSchema } from './source-worktree.ts';

export const ORG_EXECUTION_SNAPSHOT_SCHEMA_VERSION = 2 as const;

export const AgentSnapshotSchema = AgentPublicSchema;
export type AgentSnapshot = z.infer<typeof AgentSnapshotSchema>;

export const SourceSnapshotSchema = SourceSchema.omit({
  capabilities: true,
  path: true,
  pathKind: true,
});
export type SourceSnapshot = z.infer<typeof SourceSnapshotSchema>;

export const SnapshotRepositoryWorktreeSchema = z.object({
  id: z.string().uuid(),
  sourceId: z.string().uuid(),
  hostId: z.string().uuid(),
  branch: z.string().min(1),
  path: z.string().min(1),
  isPrimary: z.boolean(),
  state: RepositoryWorktreeStateSchema,
});
export type SnapshotRepositoryWorktree = z.infer<typeof SnapshotRepositoryWorktreeSchema>;

export const SnapshotHostSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
});
export type SnapshotHost = z.infer<typeof SnapshotHostSchema>;

export const SnapshotConnectionSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
});
export type SnapshotConnection = z.infer<typeof SnapshotConnectionSchema>;

export const ModelRateLimitsSchema = z.object({
  rpm: z.number().int().positive().optional(),
  rpd: z.number().int().positive().optional(),
  tpm: z.number().int().positive().optional(),
  tpd: z.number().int().positive().optional(),
});

export const ProviderSnapshotSchema = z.object({
  id: z.string().uuid(),
  orgId: OrgIdSchema,
  name: z.string().min(1),
  driver: z.string().min(1),
  apiUrl: z.string().nullable(),

  apiKeyRef: z.string().min(1).nullable(),
  headers: z.record(z.string(), z.string()),
  enabled: z.boolean(),
  maxConcurrent: z.number().int().positive().nullable().default(null),
  rateLimits: ModelRateLimitsSchema.nullable().default(null),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ProviderSnapshot = z.infer<typeof ProviderSnapshotSchema>;

export const ModelSnapshotSchema = z.object({
  id: z.string().min(1),
  providerId: z.string().uuid(),
  name: z.string().min(1),
  kind: z.string().min(1),
  metadata: z.unknown(),
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type ModelSnapshot = z.infer<typeof ModelSnapshotSchema>;

export const RuntimeSnapshotSchema = z.object({
  skillsSourceAutoLoad: OrgSettingsSchema.shape.skillsSourceAutoLoad,
  skillsEnabled: OrgSettingsSchema.shape.skillsEnabled,
  skillsPolicy: OrgSettingsSchema.shape.skillsPolicy,
  maxConcurrentRuns: OrgSettingsSchema.shape.maxConcurrentRuns,
  orgDailyBudgetUsd: OrgSettingsSchema.shape.orgDailyBudgetUsd,
  workflowAgentConcurrency: OrgSettingsSchema.shape.workflowAgentConcurrency,
  workflowsEnabled: OrgSettingsSchema.shape.workflowsEnabled,
  timezone: OrgSettingsSchema.shape.timezone,
  browser: OrgSettingsSchema.shape.browser,
  webSearch: OrgSettingsSchema.shape.webSearch,
  autoMode: AutoModeSettingsSchema.default(DEFAULT_AUTO_MODE_SETTINGS),
});
export type RuntimeSnapshot = z.infer<typeof RuntimeSnapshotSchema>;

export const OrgExecutionSnapshotSchema = z.object({
  schemaVersion: z.literal(ORG_EXECUTION_SNAPSHOT_SCHEMA_VERSION),
  revision: z.number().int().nonnegative(),
  agents: z.array(AgentSnapshotSchema),
  sources: z.array(SourceSnapshotSchema),
  repositoryWorktrees: z.array(SnapshotRepositoryWorktreeSchema),
  hosts: z.array(SnapshotHostSchema),
  connections: z.array(SnapshotConnectionSchema),
  providers: z.array(ProviderSnapshotSchema),
  models: z.array(ModelSnapshotSchema),
  fileAccessRules: z.array(FileRulePublicSchema).default([]),
  runtime: RuntimeSnapshotSchema,
});
export type OrgExecutionSnapshot = z.infer<typeof OrgExecutionSnapshotSchema>;

export const SnapshotAckStatusSchema = z.enum(['accepted', 'incompatible']);
export type SnapshotAckStatus = z.infer<typeof SnapshotAckStatusSchema>;

export const SnapshotAckFrameSchema = z.object({
  kind: z.literal('SNAPSHOT_ACK'),
  revision: z.number().int().nonnegative(),
  status: SnapshotAckStatusSchema,
  reason: z.string().min(1).optional(),
});
export type SnapshotAckFrame = z.infer<typeof SnapshotAckFrameSchema>;

export const ConnectedFrameSchema = z.object({
  kind: z.literal('CONNECTED'),
  nodeId: z.string().uuid(),
  snapshot: OrgExecutionSnapshotSchema,
});
export type ConnectedFrame = z.infer<typeof ConnectedFrameSchema>;

export const SnapshotFrameSchema = z.object({
  kind: z.literal('SNAPSHOT'),
  snapshot: OrgExecutionSnapshotSchema,
});
export type SnapshotFrame = z.infer<typeof SnapshotFrameSchema>;

export const RunEventAckFrameSchema = z.object({
  kind: z.literal('RUN_EVENT_ACK'),
  runId: z.string().uuid(),
  accepted: z.number().int().nonnegative(),
  lastSeq: z.number().int().nonnegative(),
});
export type RunEventAckFrame = z.infer<typeof RunEventAckFrameSchema>;
