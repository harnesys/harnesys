import {
  type ActorRef,
  AGENT_AVATAR_EMOJIS,
  AGENT_AVATAR_MODES,
  type AgentAutoModeOverride,
  type AgentAvatarEmoji,
  AgentAvatarEmojiSchema,
  type AgentAvatarMode,
  AgentAvatarModeSchema,
  type AgentEngineRef,
  type AgentHook,
  type AgentPrimaryModel,
  type AgentSourceLevel,
  normalizeAgentAvatarEmoji,
  type SandboxPolicy,
  type WorkspaceRef,
} from '@harnesys/contracts';
import type {
  AgentBudget,
  AgentGenerationSettings,
  AgentGraph,
  AgentMode,
  PackAssignment,
  PortRef,
  ToolOutputSettings,
} from '@harnesys/studio-shared';
import type { AgentModelRef, PermissionMap } from 'harnesys';
import type { ToolGuardRule } from 'harnesys/domain';
export const AGENT_STATUSES = ['idle', 'running', 'waiting', 'error', 'offline'] as const;
export type AgentStatus = (typeof AGENT_STATUSES)[number];
export interface Agent {
  id: string;
  orgId: string;
  parentId: string | null;
  departmentId: string | null;
  owner: ActorRef | null;
  name: string;
  primaryModel: AgentPrimaryModel | null;
  role: string;
  instructions: string;
  generation: AgentGenerationSettings | null;
  fallbackModels: AgentModelRef[];
  toolOutput: ToolOutputSettings | null;
  budget: AgentBudget | null;
  budgetUsdDaily: number | null;
  selfAdministrationEnabled: boolean;
  memoryPolicy: Record<string, unknown> | null;
  compaction: PortRef;
  autoMode: AgentAutoModeOverride | null;
  skills: string[];
  mcpServers: string[];
  tools?: string[];
  graph: AgentGraph;
  engine?: AgentEngineRef | null;
  capabilities: Record<string, PackAssignment | null>;
  capabilitiesExplicit?: boolean;
  capabilitiesDefaulted?: boolean;
  permissions: PermissionMap | null;
  guards?: ToolGuardRule[];
  sharedSourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
  color: string | null;
  avatar: string | null;
  avatarMode: AgentAvatarMode;
  avatarEmoji: AgentAvatarEmoji;
  hooks: AgentHook[];
  enabledPlugins: Record<string, boolean>;
  defaultModeId: string | null;
  defaultWorkspaceRef: WorkspaceRef | null;
  executionProfileId: string | null;
  sandboxPolicy?: SandboxPolicy | null;
  modes: AgentMode[];
  maxConcurrentRuns?: number | null;
  /** Debug: agent config records graph.trace events for graph runs. */
  graphTrace?: boolean;
  createdAt: string;
  updatedAt: string;
  status: AgentStatus;
  initials: string;
  lastActiveAt: string;
  currentTask: string;
}
export interface AgentDraft {
  name: string;
  role: string;
  instructions: string;
  ownerActorId?: string | null;
  parentId?: string | null;
  generation?: AgentGenerationSettings | null;
  fallbackModels?: AgentModelRef[];
  toolOutput?: ToolOutputSettings | null;
  budget?: AgentBudget | null;
  budgetUsdDaily?: number | null;
  selfAdministrationEnabled?: boolean;
  departmentId?: string | null;
  memoryPolicy?: Record<string, unknown> | null;
  compaction?: PortRef;
  autoMode?: AgentAutoModeOverride | null;
  capabilities?: Record<string, PackAssignment | null>;
  tools?: string[] | null;
  graph?: AgentGraph;
  engine?: AgentEngineRef | null;
  permissions?: PermissionMap | null;
  guards?: ToolGuardRule[];
  sharedSourceIds?: string[];
  sourceLevels?: Record<string, AgentSourceLevel>;
  color?: string | null;
  avatar?: string | null;
  avatarMode?: AgentAvatarMode | null;
  avatarEmoji?: AgentAvatarEmoji | null;
  hooks?: AgentHook[];
  enabledPlugins?: Record<string, boolean>;
  defaultModeId?: string | null;
  defaultWorkspaceRef?: WorkspaceRef | null;
  executionProfileId?: string | null;
  sandboxPolicy?: SandboxPolicy | null;
  modes?: AgentMode[];
  maxConcurrentRuns?: number | null;
}
export type AgentPatch = Partial<
  Pick<
    Agent,
    | 'name'
    | 'role'
    | 'instructions'
    | 'departmentId'
    | 'generation'
    | 'toolOutput'
    | 'budget'
    | 'budgetUsdDaily'
    | 'compaction'
    | 'skills'
    | 'mcpServers'
    | 'graph'
    | 'capabilities'
    | 'hooks'
    | 'enabledPlugins'
    | 'defaultModeId'
    | 'defaultWorkspaceRef'
    | 'executionProfileId'
    | 'modes'
    | 'color'
    | 'avatar'
    | 'avatarMode'
    | 'avatarEmoji'
  >
>;
export interface AgentCapabilitiesPatch {
  skills?: string[];
  mcpServers?: string[];
  hooks?: AgentHook[];
  enabledPlugins?: Record<string, boolean>;
  capabilities?: Record<string, PackAssignment | null>;
  capabilitiesTouched?: boolean;
  compaction?: unknown;
  tools?: string[] | null;
}
export function isTopLevelAgent(agent: { parentId?: string | null }): boolean {
  return !agent.parentId;
}

/** Pickers and org-level selections expose only top-level agents; subagents belong to their parent. */
export function topLevelAgents<T extends { parentId?: string | null }>(agents: readonly T[]): T[] {
  return agents.filter(isTopLevelAgent);
}

export function parseAgentAvatarMode(value: unknown): AgentAvatarMode | null {
  const parsed = AgentAvatarModeSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export function parseAgentAvatarEmoji(value: unknown): AgentAvatarEmoji | null {
  const parsed = AgentAvatarEmojiSchema.safeParse(normalizeAgentAvatarEmoji(value));
  return parsed.success ? parsed.data : null;
}

export function configuredAgentAvatarEmoji(value: unknown): AgentAvatarEmoji {
  return parseAgentAvatarEmoji(value) ?? AGENT_AVATAR_EMOJIS[0];
}

/** Stored mode for an agent: an explicit valid mode, or the legacy image/initials inference. */
export function configuredAgentAvatarMode(input: {
  avatar?: string | null;
  avatarMode?: string | null;
}): AgentAvatarMode {
  return parseAgentAvatarMode(input.avatarMode) ?? (input.avatar ? 'image' : 'initials');
}

/** Mode actually rendered: "image" without an uploaded picture falls back to initials. */
export function resolvedAgentAvatarMode(input: {
  avatar?: string | null;
  avatarMode?: string | null;
}): AgentAvatarMode {
  const mode = configuredAgentAvatarMode(input);
  if (mode === 'image' && !input.avatar) {
    return 'initials';
  }
  return mode;
}

export function findAgentForAvatar(
  agents: readonly Agent[],
  lookup: {
    agentId?: string | null;
    name?: string | null;
    color?: string | null;
    avatar?: string | null;
  },
): Agent | undefined {
  if (lookup.agentId) {
    const byId = agents.find((agent) => agent.id === lookup.agentId);
    if (byId) {
      return byId;
    }
  }
  if (!lookup.name) {
    return undefined;
  }
  const named = agents.filter((agent) => agent.name === lookup.name);
  if (named.length === 1) {
    return named[0];
  }
  return named.find(
    (agent) =>
      (lookup.color === undefined || lookup.color === null || agent.color === lookup.color) &&
      (lookup.avatar === undefined || lookup.avatar === null || agent.avatar === lookup.avatar),
  );
}

export {
  AGENT_AVATAR_EMOJIS,
  AGENT_AVATAR_MODES,
  type AgentAvatarEmoji,
  AgentAvatarEmojiSchema,
  type AgentAvatarMode,
  AgentAvatarModeSchema,
  normalizeAgentAvatarEmoji,
};

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'AG';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}
export function statusTone(status: AgentStatus): 'idle' | 'live' | 'wait' | 'danger' | 'off' {
  switch (status) {
    case 'running':
      return 'live';
    case 'waiting':
      return 'wait';
    case 'error':
      return 'danger';
    case 'offline':
      return 'off';
    case 'idle':
      return 'idle';
  }
}
export function statusLabel(status: AgentStatus): string {
  switch (status) {
    case 'idle':
      return 'Idle';
    case 'running':
      return 'Running';
    case 'waiting':
      return 'Waiting';
    case 'error':
      return 'Error';
    case 'offline':
      return 'Offline';
  }
}
export function formatContextWindow(value: number): string {
  if (value >= 1000000) {
    return `${value / 1000000}M`;
  }
  if (value >= 1000) {
    return `${value / 1000}k`;
  }
  return String(value);
}
export function agentStarters(agent: Agent): string[] {
  return [
    `What would you do first as ${agent.name}?`,
    'Give me a plan before we touch anything.',
    'Inspect the project and list key files.',
  ];
}
