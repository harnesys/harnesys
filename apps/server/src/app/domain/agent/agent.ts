import {
  AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY,
  type AgentHook,
  type AgentLevel,
  AgentMaxConcurrentRunsSchema,
  type AgentSourceLevel,
  type AgentStatus,
  type WorkspaceRef,
} from '@harnesys/contracts';

export const SELF_ADMINISTRATION_CONFIG_KEY = 'selfAdministrationEnabled';

export function selfAdministrationEnabledOf(config: Record<string, unknown>): boolean {
  return config[SELF_ADMINISTRATION_CONFIG_KEY] === true;
}

export function maxConcurrentRunsOf(config: Record<string, unknown>): number | null {
  const parsed = AgentMaxConcurrentRunsSchema.safeParse(
    config[AGENT_MAX_CONCURRENT_RUNS_CONFIG_KEY],
  );
  return parsed.success ? parsed.data : null;
}

export interface AgentRecord {
  id: string;
  orgId: string;
  name: string;
  role: string;
  instructions: string;
  budgetUsdDaily: number | null;
  level: AgentLevel;
  parentId: string | null;
  departmentId: string | null;
  ownerActorId: string | null;
  executionProfileId: string | null;
  status: AgentStatus;
  sharedSourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
  secretNames: string[];
  skills: string[];
  mcpServers: string[];
  enabledPlugins: Record<string, boolean>;
  defaultModeId: string | null;
  defaultWorkspaceRef?: WorkspaceRef | null;
  config: Record<string, unknown>;
  hooks: AgentHook[];
  createdAt: string;
  updatedAt: string;
}

export type AgentPatch = Partial<{
  name: string;
  role: string;
  instructions: string;
  budgetUsdDaily: number | null;
  level: AgentLevel;
  parentId: string | null;
  ownerActorId: string | null;
  executionProfileId: string | null;
  status: AgentStatus;
  sharedSourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
  secretNames: string[];
  skills: string[];
  mcpServers: string[];
  enabledPlugins: Record<string, boolean>;
  defaultModeId: string | null;
  defaultWorkspaceRef: WorkspaceRef | null;
  config: Record<string, unknown>;
  hooks: AgentHook[];
}>;
