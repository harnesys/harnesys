import type { WorkspaceRef } from '@harnesys/contracts';
import type {
  AgentChangeContext,
  AgentChangeDiff,
  AgentChangeSetCatalogResult,
  CapabilityDelta,
  ThreadWorkspaceSwitchInput,
} from 'harnesys';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { AGENT_CHANGE_APPROVAL_TTL_MS } from '../../domain/agent/agent-change.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { ApprovalRequester } from '../approvals/approval-request.service.ts';
import { ThreadWorkspaceService } from '../threads/thread-workspace.service.ts';
import { expireAgentChanges } from './agent-change-apply.service.ts';
import { AgentChangeSupport, requireAgentCaller, requireReason } from './agent-change-input.ts';
import { PENDING_NOTE } from './agent-change-notes.ts';

export interface ThreadWorkspaceChangeDeps {
  orgId: string;
  agents: AgentRegistryPort;
  changes: AgentChangeStorePort;
  approvals: ApprovalRequester;
  cancelApproval: (orgId: string, approvalId: string) => Promise<void>;
  audit: OrgAudit;
  transactions: OrgTransactionPort;
  threads: Pick<ThreadRepositoryPort, 'findById'>;
  workspace: ThreadWorkspaceService;
  now?: () => Date;
}

interface WorkspaceChangeValue {
  ref: WorkspaceRef | null;
  branch: string | null;
}

export async function requestThreadWorkspaceChange(
  deps: ThreadWorkspaceChangeDeps,
  support: AgentChangeSupport,
  context: AgentChangeContext,
  input: ThreadWorkspaceSwitchInput,
): Promise<AgentChangeSetCatalogResult> {
  const reason = requireReason(input.reason);
  const threadId = context.threadId;
  if (threadId === null) {
    throw new AgentValidationException(
      'switching the thread workspace needs an active thread; do it from a thread run',
    );
  }
  const caller = await requireAgentCaller(deps.agents, deps.orgId, context.callerAgentId);
  const now = support.now();
  return await deps.transactions.runInTransaction(
    deps.orgId,
    async () => {
      await expireAgentChanges(deps.orgId, deps, now.toISOString());
      const thread = await deps.threads.findById(deps.orgId, threadId);
      if (thread === undefined) {
        throw new AgentValidationException(`thread ${threadId} no longer exists`);
      }
      const snapshot = await deps.workspace.read(deps.orgId, threadId);
      if (snapshot.lockedReason === 'issue_worktree') {
        throw new AgentValidationException(
          'this issue has an attached worktree; its location is pinned. Release the worktree before switching',
        );
      }
      if (
        thread.kind === 'issue' &&
        input.workspace.kind !== 'source' &&
        input.workspace.kind !== 'worktree'
      ) {
        throw new AgentValidationException(
          'an issue workspace must be a connected source or worktree; use the issue card to change its source, subpath and branch',
        );
      }
      const before: WorkspaceChangeValue = {
        ref: snapshot.ref,
        branch: snapshot.branch,
      };
      const after: WorkspaceChangeValue = {
        ref: input.workspace,
        branch: thread.kind === 'issue' ? (input.branch ?? null) : null,
      };
      if (workspaceChangeEquals(before, after)) {
        throw new AgentValidationException('this thread already uses the requested workspace');
      }
      const delta = emptyCapabilityDelta();
      const diff: AgentChangeDiff = {
        workspace: { before, after },
      };
      const changeId = crypto.randomUUID();
      const expiresAt = new Date(now.getTime() + AGENT_CHANGE_APPROVAL_TTL_MS).toISOString();
      const approval = await support.requestApproval({
        context,
        target: caller,
        caller,
        changeId,
        reason,
        diff,
        delta,
        expiresAt,
        question: `Agent "${caller.name}" requests moving this thread to ${describeWorkspace(input.workspace)}${folderNoteOf(input.workspace)}: ${reason}`,
      });
      await support.insert({
        id: changeId,
        orgId: deps.orgId,
        agentId: caller.id,
        actorKind: 'agent',
        actorId: context.callerAgentId,
        runId: context.runId,
        threadId,
        operation: 'thread_workspace',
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
    'thread workspace change request',
  );
}

function workspaceChangeEquals(left: WorkspaceChangeValue, right: WorkspaceChangeValue): boolean {
  if (JSON.stringify(left.ref) !== JSON.stringify(right.ref)) {
    return false;
  }
  if (right.ref?.kind === 'worktree') {
    return true;
  }
  return left.branch === right.branch;
}

function emptyCapabilityDelta(): CapabilityDelta {
  return {
    added: [],
    removed: [],
    directAdded: [],
    permissionsEscalated: [],
    skillsAdded: [],
    budgetExpanded: [],
    sourcesAdded: [],
    sourceLevelsUpgraded: [],
    secretsAdded: [],
    pluginsEnabled: [],
    mcpServersAdded: [],
    modeChanged: false,
  };
}

function folderNoteOf(ref: WorkspaceRef): string {
  return ref.kind === 'folder'
    ? ' (location only; file reads and edits still need file access rules)'
    : '';
}

function describeWorkspace(ref: WorkspaceRef): string {
  if (ref.kind === 'folder') {
    return ref.path;
  }
  if (ref.kind === 'worktree') {
    return `worktree ${ref.worktreeId} of source ${ref.sourceId}`;
  }
  if (ref.kind === 'source') {
    return `source ${ref.sourceId}`;
  }
  return ref.kind === 'inherit' ? 'the agent default workspace' : 'the thread directory';
}
