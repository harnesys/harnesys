import type {
  AgentHook,
  AgentLevel,
  AgentSourceLevel,
  AgentStatus,
  WorkspaceRef,
} from '@harnesys/contracts';

export const SELF_ADMINISTRATION_CONFIG_KEY = 'selfAdministrationEnabled';

export function selfAdministrationEnabledOf(config: Record<string, unknown>): boolean {
  return config[SELF_ADMINISTRATION_CONFIG_KEY] === true;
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
  defaultRunDirectory: string | null;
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
  defaultRunDirectory: string | null;
  defaultWorkspaceRef: WorkspaceRef | null;
  config: Record<string, unknown>;
  hooks: AgentHook[];
}>;
