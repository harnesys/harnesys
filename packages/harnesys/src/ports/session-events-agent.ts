import type { WorkspaceRef } from '@harnesys/contracts';

export type AgentSessionEvents =
  | {
      type: 'agent.handoff';
      agentId: string;
      seq?: number;
      runId?: string;
    }
  | {
      type: 'agent.spawned';
      agentId: string;
      spawnId: string;
      taskInput?: unknown;
      quotaSteps?: number;
      quotaTokens?: number;
      workspace?: WorkspaceRef;
      delegated?: boolean;
      seq?: number;
      runId?: string;
    }
  | {
      type: 'agent.completed';
      agentId: string;
      spawnId: string;
      delegated?: boolean;
      seq?: number;
      runId?: string;
    }
  | {
      type: 'agent.failed';
      agentId: string;
      spawnId: string;
      code?: string;
      message?: string;
      delegated?: boolean;
      seq?: number;
      runId?: string;
    };
