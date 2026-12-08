import { Injectable } from '@harnesys/brix';
import type { AgentChangeStatus } from 'harnesys';
import type { AgentChangeRecord } from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentChangeApplyService } from './agent-change-apply.service.ts';

export interface ListAgentChangesRequest {
  orgId: string;
  agentId?: string;
  status?: AgentChangeStatus;
  limit?: number;
}

@Injectable()
export class ListAgentChangesUseCase {
  constructor(
    private readonly changes: AgentChangeStorePort,
    private readonly apply: AgentChangeApplyService,
  ) {}

  async execute(request: ListAgentChangesRequest): Promise<AgentChangeRecord[]> {
    await this.apply.expireOverdue(request.orgId);
    return await this.changes.list(request.orgId, {
      ...(request.agentId === undefined ? {} : { agentId: request.agentId }),
      ...(request.status === undefined ? {} : { status: request.status }),
      ...(request.limit === undefined ? {} : { limit: request.limit }),
    });
  }
}
