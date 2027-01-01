import type { AgentLevel, AgentStatus, WorkspaceRef } from '@harnesys/contracts';
import type { PermissionMap } from '../ports/permissions.ts';
import type { ToolExposure, ToolState } from '../ports/tools.ts';
import type { AgentBudget, AgentModeDefinition } from './agent-definition.ts';
import type { ToolGuardRule } from './tool-guard.ts';

export interface ExposurePolicy {
  default?: ToolExposure;
  direct?: string[];
  deferred?: string[];
}

export interface AgentChangeDiffEntry {
  before: unknown;
  after: unknown;
}

export type AgentChangeDiff = Record<string, AgentChangeDiffEntry>;

export interface CapabilityDelta {
  added: string[];
  removed: string[];
  directAdded: string[];
  permissionsEscalated: string[];
  skillsAdded: string[];
  budgetExpanded: string[];
  sourcesAdded: string[];
  sourceLevelsUpgraded: string[];
  secretsAdded: string[];
  pluginsEnabled: string[];
  mcpServersAdded: string[];
  modeChanged: boolean;
}

export const AGENT_CHANGE_STATUSES = [
  'pending_approval',
  'applied',
  'denied',
  'expired',
  'reverted',
] as const;
export type AgentChangeStatus = (typeof AGENT_CHANGE_STATUSES)[number];

export const AGENT_CHANGE_OPERATIONS = [
  'update',
  'thread_mode',
  'thread_workspace',
  'delete',
] as const;
export type AgentChangeOperation = (typeof AGENT_CHANGE_OPERATIONS)[number];

export interface ThreadModeSwitchInput {
  modeId: string;
  reason: string;
}

export interface ThreadWorkspaceSwitchInput {
  workspace: WorkspaceRef;
  branch?: string | null;
  reason: string;
}

export interface AgentChangeContext {
  orgId: string;
  callerAgentId: string;
  runId: string | null;
  threadId: string | null;
}

export interface AgentChangeSetChanges {
  tools?: string[] | null;
  exposure?: ExposurePolicy;
  budget?: AgentBudget | null;
  skills?: string[];
  permissions?: PermissionMap;
  modeId?: string | null;
  modes?: AgentModeDefinition[] | null;
  mcpServers?: string[];
  enabledPlugins?: Record<string, boolean>;
  sharedSourceIds?: string[];
  sourceLevels?: Record<string, 'read' | 'edit'>;
  secretNames?: string[];
}

export interface AgentChangeSetInput {
  agentId: string;
  changes: AgentChangeSetChanges;
  reason: string;
}

export type AgentChangeSetStatus = 'applied' | 'pending_approval';

export interface AgentChangeSetResult {
  changeId: string;
  status: AgentChangeSetStatus;
  capabilityDelta: CapabilityDelta;
  diff: AgentChangeDiff;
  approvalId?: string;
  expiresAt?: string;
}

export interface AgentChangeRevertResult {
  restored: true;
  effectiveFrom: 'next-run';
  note: string;
  diff: AgentChangeDiff;
}

export interface AgentChangeSummary {
  id: string;
  agentId: string;
  operation: AgentChangeOperation;
  status: AgentChangeStatus;
  reason: string;
  diff: AgentChangeDiff;
  capabilityDelta: CapabilityDelta;
  approvalId: string | null;
  expiresAt: string | null;
  requestedAt: string;
  appliedAt: string | null;
  revertedAt: string | null;
}

export type AgentGrantSource = 'pack' | 'mcp' | 'host' | 'core';

export interface AgentGrant {
  name: string;
  /** null when the tool is not granted; exposure only describes granted tools. */
  exposure: ToolExposure | null;
  gate: 'allow' | 'ask' | 'deny';
  source: AgentGrantSource;
  state: ToolState;
  group?: string;
}

export interface AgentDeadRef {
  kind: 'tool' | 'skill' | 'mcp' | 'mode';
  name: string;
  reason: string;
}

export interface AgentDetails {
  id: string;
  name: string;
  role: string;
  instructions: string;
  level: AgentLevel;
  parentId: string | null;
  status: AgentStatus;
  owner: { actorId: string; name: string } | null;
  budget: AgentBudget | null;
  permissions: PermissionMap;
  guards?: ToolGuardRule[];
  skills: string[];
  tools: string[] | null;
  modeId: string | null;
  mode: { id: string; name: string; source: 'agent' | 'preset' } | null;
  exposure: { default: ToolExposure; direct: string[]; deferred: string[] };
  modes: AgentModeDefinition[];
  grants: AgentGrant[];
  verification: { unverifiedTools: string[]; deadRefs: AgentDeadRef[] };
}
