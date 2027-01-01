import type {
  ActorRef,
  AgentAvatarEmoji,
  AgentAvatarMode,
  CreateModePresetBody,
  ModePresetPublic,
  UpdateModePresetBody,
  WorkspaceRef,
} from '@harnesys/contracts';
import type {
  AgentChangeRevertResult,
  AgentChangeSetInput,
  AgentChangeSetResult,
  AgentChangeStatus,
  AgentChangeSummary,
  AgentDetails,
  ThreadModeSwitchInput,
  ThreadWorkspaceSwitchInput,
} from '../domain/agent-administration.ts';
import type {
  AgentBudget,
  AgentDefinition,
  AgentGraph,
  AgentModeDefinition,
  AgentModelRef,
} from '../domain/agent-definition.ts';
import type { CapabilityScope, PackAssignment, PackAvailability } from '../domain/pack.ts';
import type { ToolGuardRule } from '../domain/tool-guard.ts';
import type { PermissionMap } from './permissions.ts';
import type { AgentWorkspaceInput } from './sources.ts';
import type { SideEffect, ToolExposure, ToolState } from './tools.ts';

export interface AgentCatalogSummary {
  id: string;
  name: string;
  role: string;
  instructions: string;
  parentId?: string | null;
  color?: string;
  avatarMode?: AgentAvatarMode;
  avatarEmoji?: AgentAvatarEmoji;
  plugin?: boolean;
}
export interface AgentCatalogDefinition {
  id: string;
  definition: AgentDefinition;
}
export interface AgentCatalogCreateInput {
  name: string;
  role: string;
  instructions: string;
  tools?: string[];
  skills?: string[];
  mcpServers?: string[];
  hooks?: unknown[];
  maxStopAttempts?: number;
  budget?: AgentBudget;
  packs?: Record<string, PackAssignment | null>;
  graph?: AgentGraph;
  model?: AgentModelRef;
  parentId?: string;
  permissions?: PermissionMap;
  guards?: ToolGuardRule[];
  color?: string;
  avatarMode?: AgentAvatarMode;
  avatarEmoji?: AgentAvatarEmoji;
  modeId?: string;
}
export interface AgentCatalogModel {
  provider: string;
  model: string;
  effort?: string;
}
export interface AgentCatalogPatch {
  name?: string;
  role?: string;
  instructions?: string;
  budget?: AgentBudget;
  model?: AgentCatalogModel;
  budgetUsdDaily?: number | null;
  status?: 'active' | 'archived';
  parentId?: string | null;
  executionProfileId?: string | null;
  defaultModeId?: string | null;
  sharedSourceIds?: string[];
  sourceLevels?: Record<string, 'read' | 'edit'>;
  secretNames?: string[];
  skills?: string[];
  mcpServers?: string[];
  enabledPlugins?: Record<string, boolean>;
  hooks?: unknown[];
  maxStopAttempts?: number;
  config?: Record<string, unknown>;
  permissions?: PermissionMap;
  guards?: ToolGuardRule[];
  tools?: string[];
}
export interface AgentCatalogCreated {
  id: string;
  name: string;
  role: string;
  instructions: string;
  parentId?: string | null;
  tools?: string[];
  unverifiedTools?: string[];
  model?: AgentCatalogModel;
  budget?: AgentBudget;
  permissions?: PermissionMap;
  guards?: ToolGuardRule[];
  ownerActorId: string | null;
  owner: ActorRef | null;
  ownerWarning: string | null;
}
export interface PackToolInfo {
  name: string;
  description: string;
  sideEffect?: SideEffect;
  operations?: string[];
  interactive?: boolean;
  exposure?: ToolExposure;
  source?: string;
  state?: ToolState;
  group?: string;
  schemaTokens?: number;
}
export interface PackDisabledToolInfo {
  name: string;
  reason: string;
}
export interface PackInventoryGroup {
  source: string;
  tools: PackToolInfo[];
  availability: PackAvailability;
  reason?: string;
  disabledTools?: PackDisabledToolInfo[];
  deferred?: string[];
  toolCount?: number;
  allowed?: string[];
}
/** Layers a catalog read model can attribute the run's mode to; the run layer never reaches a port. */
export type ModeSource = 'thread' | 'agent-default' | 'none';
export interface AgentLocalModes {
  modes: AgentModeDefinition[];
  modeId: string | null;
  active?: { modeId: string | null; source: ModeSource };
}
export type AgentChangeSetEffectiveFrom = 'next-run' | 'after-approval';

export interface AgentResolvedSourcePath {
  path: string;
  sourceId: string;
}

export type AgentCatalogDetails = AgentDetails & {
  sharedSourcePaths: string[];
  sourceLevels: Record<string, 'read' | 'edit'>;
  sourcesPathUnavailable?: number;
};

export interface AgentChangeSetCatalogResult extends AgentChangeSetResult {
  effectiveFrom: AgentChangeSetEffectiveFrom;
  note: string;
}
export interface AgentsCatalogPort {
  list(
    scope: CapabilityScope,
    filter?: {
      role?: string;
      name?: string;
    },
  ): Promise<AgentCatalogSummary[]>;
  get(scope: CapabilityScope, id: string): Promise<AgentDefinition | null>;
  listDefinitions?(scope: CapabilityScope): Promise<AgentCatalogDefinition[]>;
  listModePresets?(scope: CapabilityScope): Promise<ModePresetPublic[] | null>;
  createModePreset?(scope: CapabilityScope, body: CreateModePresetBody): Promise<ModePresetPublic>;
  updateModePreset?(
    scope: CapabilityScope,
    id: string,
    body: UpdateModePresetBody,
  ): Promise<ModePresetPublic>;
  deleteModePreset?(scope: CapabilityScope, id: string): Promise<void>;
  listLocalModes?(scope: CapabilityScope, agentId: string): Promise<AgentLocalModes>;
  create(scope: CapabilityScope, input: AgentCatalogCreateInput): Promise<AgentCatalogCreated>;
  patch?(scope: CapabilityScope, id: string, patch: AgentCatalogPatch): Promise<void>;
  packInventory?(scope?: CapabilityScope): Promise<PackInventoryGroup[]>;
  changeSet?(
    scope: CapabilityScope,
    input: AgentChangeSetInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult>;
  changeRevert?(
    scope: CapabilityScope,
    changeId: string,
    runId: string | null,
  ): Promise<AgentChangeRevertResult>;
  switchThreadMode?(
    scope: CapabilityScope,
    input: ThreadModeSwitchInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult>;
  switchThreadWorkspace?(
    scope: CapabilityScope,
    input: ThreadWorkspaceSwitchInput,
    runId: string | null,
    threadId?: string | null,
  ): Promise<AgentChangeSetCatalogResult>;
  resolveWorkspace?(scope: CapabilityScope, input: AgentWorkspaceInput): Promise<WorkspaceRef>;
  resolveSourcePaths?(
    scope: CapabilityScope,
    paths: readonly string[],
  ): Promise<AgentResolvedSourcePath[]>;
  sourcePathsByIds?(
    scope: CapabilityScope,
    sourceIds: readonly string[],
  ): Promise<Record<string, string | null>>;
  getDetails?(scope: CapabilityScope, agentId: string): Promise<AgentCatalogDetails | null>;
  listChanges?(
    scope: CapabilityScope,
    filter?: { agentId?: string; status?: AgentChangeStatus; limit?: number },
  ): Promise<AgentChangeSummary[]>;
  remove?(
    scope: CapabilityScope,
    id: string,
  ): Promise<
    | {
        ok: true;
      }
    | {
        error: string;
      }
  >;
}
