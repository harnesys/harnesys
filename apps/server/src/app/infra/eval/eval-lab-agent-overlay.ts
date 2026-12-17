import { Injectable, type ModuleDestroyHook } from '@harnesys/brix';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { EvalLabAgentOverlayPort } from '../../domain/eval/eval-lab-agent-overlay.port.ts';

@Injectable()
export class EvalLabAgentOverlay extends EvalLabAgentOverlayPort implements ModuleDestroyHook {
  private readonly records = new Map<string, Map<string, AgentRecord>>();

  override register(orgId: string, record: AgentRecord): void {
    const orgRecords = this.records.get(orgId) ?? new Map<string, AgentRecord>();
    orgRecords.set(record.id, record);
    this.records.set(orgId, orgRecords);
  }

  override unregister(orgId: string, agentId: string): void {
    const orgRecords = this.records.get(orgId);
    if (orgRecords === undefined) {
      return;
    }
    orgRecords.delete(agentId);
    if (orgRecords.size === 0) {
      this.records.delete(orgId);
    }
  }

  override list(orgId: string): AgentRecord[] {
    const orgRecords = this.records.get(orgId);
    return orgRecords === undefined ? [] : [...orgRecords.values()];
  }

  override findById(orgId: string, agentId: string): AgentRecord | undefined {
    return this.records.get(orgId)?.get(agentId);
  }

  onModuleDestroy(): void {
    this.records.clear();
  }
}
