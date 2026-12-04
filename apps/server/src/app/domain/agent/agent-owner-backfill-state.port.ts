export type AgentOwnerBackfillStatus = 'applied' | 'skipped';

export interface AgentOwnerBackfillStateRecord {
  orgId: string;
  status: AgentOwnerBackfillStatus;
  reason: string | null;
  activePeople: number;
  ownerCandidates: number;
  updatedAgents: number;
  decidedAt: string;
}

export abstract class AgentOwnerBackfillStatePort {
  abstract find(orgId: string): Promise<AgentOwnerBackfillStateRecord | null>;
  abstract record(state: AgentOwnerBackfillStateRecord): Promise<void>;
}
