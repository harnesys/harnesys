import type { AgentRecord } from '../agent/agent.ts';

export abstract class EvalLabAgentOverlayPort {
  abstract register(orgId: string, record: AgentRecord): void;
  abstract unregister(orgId: string, agentId: string): void;
  abstract list(orgId: string): AgentRecord[];
  abstract findById(orgId: string, agentId: string): AgentRecord | undefined;
}
