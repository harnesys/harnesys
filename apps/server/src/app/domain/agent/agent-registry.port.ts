import type { AgentPatch, AgentRecord } from './agent.ts';

export abstract class AgentRegistryPort {
  abstract list(orgId: string): Promise<AgentRecord[]>;
  abstract findById(orgId: string, id: string): Promise<AgentRecord | undefined>;
  abstract findByName(orgId: string, name: string): Promise<AgentRecord | undefined>;
  abstract insert(rec: AgentRecord): Promise<AgentRecord>;
  abstract update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord>;
  abstract delete(orgId: string, id: string): Promise<void>;
}
