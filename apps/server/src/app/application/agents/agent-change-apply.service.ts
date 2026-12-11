import { Injectable } from '@harnesys/brix';
import { type WorkspaceRef, WorkspaceRefSchema } from '@harnesys/contracts';
import type { AgentChangeRecord } from '../../domain/agent/agent-change.ts';
import { AgentChangeConflictException } from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { OrgAudit, type OrgAuditRow } from '../../domain/fleet/org-audit.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { runModeOf } from '../threads/thread.helpers.ts';
import { ThreadBroadcastNotifier } from '../threads/thread-broadcast.notifier.ts';
import { ThreadWorkspaceService } from '../threads/thread-workspace.service.ts';
import { assertAgentStateMatches, patchFromValues, valuesOf } from './agent-change-patch.ts';

export interface AgentChangeExpiryDeps {
  changes: AgentChangeStorePort;
  cancelApproval: (orgId: string, approvalId: string) => Promise<void>;
  audit: OrgAudit;
}

export async function expireAgentChanges(
  orgId: string,
  deps: AgentChangeExpiryDeps,
  now = new Date().toISOString(),
): Promise<number> {
  const expired = await deps.changes.listExpired(orgId, now);
  let count = 0;
  for (const change of expired) {
    const updated = await deps.changes.transition(orgId, change.id, 'pending_approval', 'expired');
    if (updated === null) {
      continue;
    }
    if (change.approvalId !== null) {
      await deps.cancelApproval(orgId, change.approvalId);
    }
    await deps.audit.append(orgId, auditRow('system', 'system', 'agent.change.expired', change.id));
    count += 1;
  }
  return count;
}

function auditRow(
  actorKind: string,
  actorId: string,
  action: string,
  resource: string,
  result = 'ok',
): OrgAuditRow {
  return {
    id: crypto.randomUUID(),
    at: new Date().toISOString(),
    actorKind,
    actorId,
    viaNodeId: null,
    action,
    resource,
    result,
  };
}

@Injectable()
export class AgentChangeApplyService {
  constructor(
    private readonly changes: AgentChangeStorePort,
    private readonly approvals: ApprovalStorePort,
    private readonly agents: AgentRegistryPort,
    private readonly transactions: OrgTransactionPort,
    private readonly audit: OrgAudit,
    private readonly threads: ThreadRepositoryPort,
    private readonly notifier: ThreadBroadcastNotifier,
    private readonly workspace: ThreadWorkspaceService,
    private readonly issueEvents: IssueEventsPort,
  ) {}

  async assertDecidable(orgId: string, approval: ApprovalRecord): Promise<void> {
    const change = await this.changes.get(orgId, approval.interruptId);
    if (change === null) {
      throw new AgentChangeConflictException('agent change no longer exists', {
        changeId: approval.interruptId,
      });
    }
    if (change.status !== 'pending_approval') {
      throw new AgentChangeConflictException('agent change is not pending approval', {
        changeId: change.id,
        status: change.status,
      });
    }
    if (change.expiresAt !== null && change.expiresAt <= new Date().toISOString()) {
      await this.expireOverdue(orgId);
      throw new AgentChangeConflictException(
        'agent change expired before the approval decision; ask for a new change request',
        { changeId: change.id, expiresAt: change.expiresAt },
      );
    }
  }

  async applyApproved(orgId: string, approval: ApprovalRecord): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const change = await this.requirePending(orgId, approval.interruptId);
        assertNotExpired(change);
        await this.applyOperation(orgId, change);
        const applied = await this.changes.transition(
          orgId,
          change.id,
          'pending_approval',
          'applied',
          new Date().toISOString(),
        );
        if (applied === null) {
          throw new AgentChangeConflictException('agent change is no longer pending', {
            changeId: change.id,
          });
        }
        await this.audit.append(
          orgId,
          auditRow(
            'user',
            approval.decidedByActorId ?? 'system',
            'agent.change.approved',
            change.id,
          ),
        );
        await this.audit.append(
          orgId,
          auditRow(change.actorKind, change.actorId, 'agent.change.applied', change.id),
        );
      },
      'agent change apply',
    );
  }

  async applyDenied(orgId: string, approval: ApprovalRecord): Promise<void> {
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        const change = await this.requirePending(orgId, approval.interruptId);
        const denied = await this.changes.transition(
          orgId,
          change.id,
          'pending_approval',
          'denied',
        );
        if (denied === null) {
          throw new AgentChangeConflictException('agent change is no longer pending', {
            changeId: change.id,
          });
        }
        await this.audit.append(
          orgId,
          auditRow(
            'user',
            approval.decidedByActorId ?? 'system',
            'agent.change.rejected',
            change.id,
            'denied',
          ),
        );
      },
      'agent change deny',
    );
  }

  async expireOverdue(orgId: string): Promise<number> {
    return await this.transactions.runInTransaction(orgId, () =>
      expireAgentChanges(orgId, {
        changes: this.changes,
        cancelApproval: async (targetOrgId, approvalId) => {
          await this.approvals.cancel(targetOrgId, approvalId);
        },
        audit: this.audit,
      }),
    );
  }

  private async requirePending(orgId: string, changeId: string): Promise<AgentChangeRecord> {
    const change = await this.changes.get(orgId, changeId);
    if (change === null || change.status !== 'pending_approval') {
      throw new AgentChangeConflictException('agent change is not pending approval', {
        changeId,
      });
    }
    return change;
  }

  private async applyOperation(orgId: string, change: AgentChangeRecord): Promise<void> {
    if (change.operation === 'delete') {
      throw new AgentChangeConflictException(
        'agent deletion is not available in this build; request an update change instead',
        { changeId: change.id },
      );
    }
    if (change.operation === 'thread_mode') {
      await this.applyThreadMode(orgId, change);
      return;
    }
    if (change.operation === 'thread_workspace') {
      await this.applyThreadWorkspace(orgId, change);
      return;
    }
    const agent = await this.agents.findById(orgId, change.agentId);
    if (agent === undefined) {
      throw new AgentChangeConflictException('agent changed by this approval no longer exists', {
        changeId: change.id,
        agentId: change.agentId,
      });
    }
    assertAgentStateMatches(
      agent,
      change,
      'before',
      'agent state changed after this change was requested; refuse to apply over newer edits',
    );
    await this.agents.update(
      orgId,
      change.agentId,
      patchFromValues(agent, valuesOf(change.diff, 'after')),
    );
  }

  private async applyThreadWorkspace(orgId: string, change: AgentChangeRecord): Promise<void> {
    const threadId = change.threadId;
    if (threadId === null) {
      throw new AgentChangeConflictException('this workspace change has no thread', {
        changeId: change.id,
      });
    }
    const entry = change.diff.workspace;
    const before = workspaceValueOf(entry?.before);
    const after = workspaceValueOf(entry?.after);
    if (before === null || after === null) {
      throw new AgentChangeConflictException('thread workspace change has no target', {
        changeId: change.id,
      });
    }
    const thread = await this.threads.findById(orgId, threadId);
    if (thread === undefined) {
      throw new AgentChangeConflictException(
        'the thread for this workspace change no longer exists',
        { changeId: change.id, threadId },
      );
    }
    const current = await this.workspace.read(orgId, threadId);
    if (!workspaceChangeEquals({ ref: current.ref, branch: current.branch }, before)) {
      throw new AgentChangeConflictException(
        'thread workspace changed after this change was requested; refuse to apply over newer edits',
        { changeId: change.id, threadId },
      );
    }
    try {
      const result = await this.workspace.write(orgId, threadId, after.ref, {
        allowActiveRun: true,
        branch: after.branch,
        now: new Date().toISOString(),
      });
      if (result.thread !== null) {
        await this.notifier.publishThread(orgId, result.thread);
      }
      if (result.issue !== null) {
        this.issueEvents.emit(orgId, { type: 'issue', issue: result.issue });
      }
    } catch (error) {
      throw new AgentChangeConflictException(
        error instanceof Error ? error.message : String(error),
        { changeId: change.id, threadId },
      );
    }
  }

  private async applyThreadMode(orgId: string, change: AgentChangeRecord): Promise<void> {
    const threadId = change.threadId;
    if (threadId === null) {
      throw new AgentChangeConflictException('this thread mode change has no thread', {
        changeId: change.id,
      });
    }
    const thread = await this.threads.findById(orgId, threadId);
    if (thread === undefined) {
      throw new AgentChangeConflictException('the thread for this mode change no longer exists', {
        changeId: change.id,
        threadId,
      });
    }
    const entry = change.diff.runMode;
    const before = typeof entry?.before === 'string' ? entry.before : null;
    const after = entry?.after;
    if (typeof after !== 'string') {
      throw new AgentChangeConflictException('thread mode change has no target mode', {
        changeId: change.id,
      });
    }
    const current = runModeOf(thread) ?? null;
    if (current !== before) {
      throw new AgentChangeConflictException(
        'thread mode changed after this change was requested; refuse to apply over newer edits',
        { changeId: change.id, threadId, current, expected: before },
      );
    }
    const updated = await this.threads.patch(orgId, threadId, {
      metadata: { ...thread.metadata, runMode: after },
    });
    await this.notifier.publishThread(orgId, updated);
  }
}

interface WorkspaceChangeValue {
  ref: WorkspaceRef | null;
  branch: string | null;
}

function workspaceValueOf(value: unknown): WorkspaceChangeValue | null {
  if (value === null || typeof value !== 'object') {
    return null;
  }
  const record = value as { ref?: unknown; branch?: unknown };
  const ref = record.ref === null ? null : WorkspaceRefSchema.safeParse(record.ref);
  if (ref !== null && !ref.success) {
    return null;
  }
  return {
    ref: ref === null ? null : ref.data,
    branch: typeof record.branch === 'string' ? record.branch : null,
  };
}

function workspaceChangeEquals(
  left: { ref: WorkspaceRef | null; branch: string | null },
  right: { ref: WorkspaceRef | null; branch: string | null },
): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function assertNotExpired(change: AgentChangeRecord): void {
  if (change.expiresAt !== null && change.expiresAt <= new Date().toISOString()) {
    throw new AgentChangeConflictException(
      'agent change expired before it could be applied; ask for a new change request',
      { changeId: change.id, expiresAt: change.expiresAt },
    );
  }
}
