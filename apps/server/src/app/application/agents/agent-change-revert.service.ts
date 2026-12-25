import { Injectable } from '@harnesys/brix';
import type { AgentChangeRevertResult } from 'harnesys';
import {
  AgentChangeConflictException,
  type AgentChangeRecord,
} from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgAudit, type OrgAuditRow } from '../../domain/fleet/org-audit.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { APPLIED_NOTE } from './agent-change-notes.ts';
import { assertAgentStateMatches, patchFromValues, valuesOf } from './agent-change-patch.ts';

export interface AgentChangeRevertRequest {
  orgId: string;
  changeId: string;
  actor: { kind: string; id: string };
}

@Injectable()
export class AgentChangeRevertService {
  constructor(
    private readonly changes: AgentChangeStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(request: AgentChangeRevertRequest): Promise<AgentChangeRevertResult> {
    return await this.transactions.runInTransaction(
      request.orgId,
      async () => {
        const change = await this.requireApplied(request.orgId, request.changeId);
        const agent = await this.agents.findById(request.orgId, change.agentId);
        if (agent === undefined) {
          throw new AgentChangeConflictException('agent changed by this change no longer exists', {
            changeId: change.id,
            agentId: change.agentId,
          });
        }
        assertAgentStateMatches(
          agent,
          change,
          'after',
          'agent state changed after this change was applied; refuse to revert over newer edits',
        );
        await this.agents.update(
          request.orgId,
          change.agentId,
          patchFromValues(agent, valuesOf(change.diff, 'before')),
        );
        const reverted = await this.changes.transition(
          request.orgId,
          change.id,
          'applied',
          'reverted',
          new Date().toISOString(),
        );
        if (reverted === null) {
          throw new AgentChangeConflictException('agent change is no longer applied', {
            changeId: change.id,
          });
        }
        await this.audit.append(
          request.orgId,
          auditRow(request.actor, 'agent.change.reverted', change.id),
        );
        return {
          restored: true,
          effectiveFrom: 'next-run',
          note: APPLIED_NOTE,
          diff: change.diff,
        };
      },
      'agent change revert',
    );
  }

  private async requireApplied(orgId: string, changeId: string): Promise<AgentChangeRecord> {
    const change = await this.changes.get(orgId, changeId);
    if (change === null || change.status !== 'applied') {
      throw new AgentChangeConflictException('only applied changes can be reverted', {
        changeId,
      });
    }
    if (change.operation === 'delete') {
      throw new AgentChangeConflictException('delete changes cannot be reverted', { changeId });
    }
    if (change.operation === 'thread_mode') {
      throw new AgentChangeConflictException(
        'thread mode changes are not reverted here; request the previous mode with modes action "switch"',
        { changeId },
      );
    }
    if (change.operation === 'thread_workspace') {
      throw new AgentChangeConflictException(
        'thread workspace changes are not reverted here; request the previous location with workspace_switch',
        { changeId },
      );
    }
    return change;
  }
}

function auditRow(
  actor: { kind: string; id: string },
  action: string,
  resource: string,
): OrgAuditRow {
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actorKind: actor.kind,
    actorId: actor.id,
    viaNodeId: null,
    action,
    resource,
    result: 'ok',
  };
}
