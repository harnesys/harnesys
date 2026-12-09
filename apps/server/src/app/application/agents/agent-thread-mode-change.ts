import { DEFAULT_MODE_ID } from '@harnesys/contracts';
import type {
  AgentChangeContext,
  AgentChangeDiff,
  AgentChangeSetCatalogResult,
  ThreadModeSwitchInput,
} from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { type AgentRecord, selfAdministrationEnabledOf } from '../../domain/agent/agent.ts';
import {
  AGENT_CHANGE_APPROVAL_TTL_MS,
  SelfAdministrationDisabledException,
} from '../../domain/agent/agent-change.ts';
import {
  type AgentCapabilitySnapshot,
  capabilityDeltaOf,
  capabilitySnapshotInMode,
} from '../../domain/agent/agent-change-gate.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { ApprovalRequester } from '../approvals/approval-request.service.ts';
import { runModeOf } from '../threads/thread.helpers.ts';
import { localModeIdsOf } from './agent.helpers.ts';
import { expireAgentChanges } from './agent-change-apply.service.ts';
import { AgentChangeSupport, requireAgentCaller, requireReason } from './agent-change-input.ts';
import { PENDING_NOTE } from './agent-change-notes.ts';

export interface ThreadModeChangeDeps {
  orgId: string;
  agents: AgentRegistryPort;
  changes: AgentChangeStorePort;
  approvals: ApprovalRequester;
  cancelApproval: (orgId: string, approvalId: string) => Promise<void>;
  audit: OrgAudit;
  transactions: OrgTransactionPort;
  snapshotOf: (agent: AgentRecord) => Promise<AgentCapabilitySnapshot>;
  threads?: Pick<ThreadRepositoryPort, 'findById' | 'patch'>;
  now?: () => Date;
}

export async function requestThreadModeChange(
  deps: ThreadModeChangeDeps,
  support: AgentChangeSupport,
  context: AgentChangeContext,
  input: ThreadModeSwitchInput,
): Promise<AgentChangeSetCatalogResult> {
  const reason = requireReason(input.reason);
  const modeId = input.modeId.trim();
  if (modeId === '') {
    throw new AgentValidationException('modeId is required');
  }
  const threadId = context.threadId;
  if (threadId === null) {
    throw new AgentValidationException(
      'switching the thread mode needs an active thread; do it from a thread run',
    );
  }
  const threads = deps.threads;
  if (threads === undefined) {
    throw new AgentValidationException('thread mode switching is unavailable on this host');
  }
  const target = await deps.agents.findById(deps.orgId, context.callerAgentId);
  if (target === undefined) {
    throw new AgentValidationException('the calling agent no longer exists');
  }
  const caller = await requireAgentCaller(deps.agents, deps.orgId, context.callerAgentId);
  if (!selfAdministrationEnabledOf(target.config)) {
    throw new SelfAdministrationDisabledException();
  }
  if (!localModeIdsOf(target.config).has(modeId)) {
    throw new AgentValidationException(
      `"${modeId}" is not a local mode of "${target.name}"; modes_list shows the available ids`,
    );
  }
  const now = support.now();
  return await deps.transactions.runInTransaction(
    deps.orgId,
    async () => {
      await expireAgentChanges(deps.orgId, deps, now.toISOString());
      const thread = await threads.findById(deps.orgId, threadId);
      if (thread === undefined) {
        throw new AgentValidationException(`thread ${threadId} no longer exists`);
      }
      const before = runModeOf(thread) ?? null;
      if (before === modeId) {
        throw new AgentValidationException(`this thread already runs mode "${modeId}"`);
      }
      const snapshot = await deps.snapshotOf(target);
      const delta = capabilityDeltaOf(
        capabilitySnapshotInMode(snapshot, before ?? target.defaultModeId ?? DEFAULT_MODE_ID),
        capabilitySnapshotInMode(snapshot, modeId),
      );
      const diff: AgentChangeDiff = { runMode: { before, after: modeId } };
      const changeId = crypto.randomUUID();
      const expiresAt = new Date(now.getTime() + AGENT_CHANGE_APPROVAL_TTL_MS).toISOString();
      const approval = await support.requestApproval({
        context,
        target,
        caller,
        changeId,
        reason,
        diff,
        delta,
        expiresAt,
        question: `Agent "${caller.name}" requests switching this thread to mode "${modeId}": ${reason}`,
      });
      await support.insert({
        id: changeId,
        orgId: deps.orgId,
        agentId: target.id,
        actorKind: 'agent',
        actorId: context.callerAgentId,
        runId: context.runId,
        threadId,
        operation: 'thread_mode',
        status: 'pending_approval',
        reason,
        diff,
        capabilityDelta: delta,
        approvalId: approval.id,
        expiresAt,
        requestedAt: now.toISOString(),
        appliedAt: null,
        revertedAt: null,
      });
      await support.audit(context, 'agent.change.requested', changeId, 'pending');
      return {
        changeId,
        status: 'pending_approval',
        effectiveFrom: 'after-approval',
        note: PENDING_NOTE,
        diff,
        capabilityDelta: delta,
        approvalId: approval.id,
        expiresAt,
      };
    },
    'thread mode change request',
  );
}
