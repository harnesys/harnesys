import { Injectable } from '@harnesys/brix';
import type { AgentPatch, AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EvalLabAgentOverlayPort } from '../../domain/eval/eval-lab-agent-overlay.port.ts';
import { AgentRegistryAdapter } from './agent-registry.adapter.ts';

@Injectable()
export class AgentRegistryWithLabOverlay extends AgentRegistryPort {
  constructor(
    private readonly base: AgentRegistryAdapter,
    private readonly overlay: EvalLabAgentOverlayPort,
  ) {
    super();
  }

  override list(orgId: string): Promise<AgentRecord[]> {
    return this.base.list(orgId);
  }

  override async findById(orgId: string, id: string): Promise<AgentRecord | undefined> {
    const overlayRecord = this.overlay.findById(orgId, id);
    if (overlayRecord !== undefined) {
      return overlayRecord;
    }
    return await this.base.findById(orgId, id);
  }

  override findByName(orgId: string, name: string): Promise<AgentRecord | undefined> {
    return this.base.findByName(orgId, name);
  }

  override insert(rec: AgentRecord): Promise<AgentRecord> {
    return this.base.insert(rec);
  }

  override update(orgId: string, id: string, patch: AgentPatch): Promise<AgentRecord> {
    return this.base.update(orgId, id, patch);
  }

  override delete(orgId: string, id: string): Promise<void> {
    return this.base.delete(orgId, id);
  }
}
