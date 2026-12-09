import type { AgentChangeStatus } from 'harnesys';
import type {
  AgentChangeInsert,
  AgentChangeListFilter,
  AgentChangeRecord,
} from './agent-change.ts';

export abstract class AgentChangeStorePort {
  abstract insert(orgId: string, change: AgentChangeInsert): Promise<AgentChangeRecord>;
  abstract get(orgId: string, changeId: string): Promise<AgentChangeRecord | null>;
  abstract list(orgId: string, filter?: AgentChangeListFilter): Promise<AgentChangeRecord[]>;
  abstract listExpired(orgId: string, now: string, limit?: number): Promise<AgentChangeRecord[]>;
  abstract lastSelfAppliedChange(orgId: string, agentId: string): Promise<AgentChangeRecord | null>;
  abstract transition(
    orgId: string,
    changeId: string,
    from: AgentChangeStatus,
    to: AgentChangeStatus,
    at?: string,
  ): Promise<AgentChangeRecord | null>;
}
