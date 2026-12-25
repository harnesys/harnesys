import type {
  AgentChangeContext,
  AgentChangeDiff,
  AgentChangeSetCatalogResult,
  AgentChangeSetChanges,
  AgentChangeSetInput,
  AgentChangeStatus,
  CapabilityDelta,
  ThreadModeSwitchInput,
  ThreadWorkspaceSwitchInput,
} from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import {
  AgentNotFoundException,
  AgentValidationException,
} from '../../domain/agent/agent.error.ts';
import { type AgentRecord, selfAdministrationEnabledOf } from '../../domain/agent/agent.ts';
import {
  AGENT_CHANGE_APPROVAL_TTL_MS,
  SelfAdministrationDisabledException,
} from '../../domain/agent/agent-change.ts';
import {
  type AgentCapabilitySnapshot,
  capabilityDeltaOf,
  isExpansion,
  selfRevertOf,
} from '../../domain/agent/agent-change-gate.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import type { ApprovalRequester } from '../approvals/approval-request.service.ts';
import { runModeOf } from '../threads/thread.helpers.ts';
import { ThreadWorkspaceService } from '../threads/thread-workspace.service.ts';
import { expireAgentChanges } from './agent-change-apply.service.ts';
import {
  AgentChangeSupport,
  requireActiveOwner,
  requireAgentCaller,
  requireNonEmptyChanges,
  requireReason,
  resolveAgentTarget,
} from './agent-change-input.ts';
import { APPLIED_NOTE, PENDING_NOTE } from './agent-change-notes.ts';
import {
  type BuiltAgentChange,
  buildAgentChange,
  currentValueOf,
  jsonEqual,
  patchFromValues,
  valuesOf,
} from './agent-change-patch.ts';
import { requestThreadModeChange } from './agent-thread-mode-change.ts';
import { requestThreadWorkspaceChange } from './agent-thread-workspace-change.ts';

const NO_OP_MESSAGE = 'agent change set does not modify the agent';

export interface AgentChangeSetDeps {
  orgId: string;
  agents: AgentRegistryPort;
  changes: AgentChangeStorePort;
  approvals: ApprovalRequester;
  cancelApproval: (orgId: string, approvalId: string) => Promise<void>;
  actors: ActorDirectoryPort;
  modes: ModePresetRegistryPort;
  audit: OrgAudit;
  transactions: OrgTransactionPort;
  toolPacks: ToolPackResolverPort;
  snapshotOf: (agent: AgentRecord) => Promise<AgentCapabilitySnapshot>;
  threads?: Pick<ThreadRepositoryPort, 'findById' | 'patch'>;
  threadWorkspace?: ThreadWorkspaceService;
  now?: () => Date;
}

interface AgentChangeInsertDraft {
  context: AgentChangeContext;
  target: AgentRecord;
  id: string;
  operation: 'update';
  status: AgentChangeStatus;
  reason: string;
  diff: AgentChangeDiff;
  delta: CapabilityDelta;
  approvalId: string | null;
  appliedAt: string | null;
  expiresAt?: string | null;
}

export class AgentChangeSetService {
  private readonly support: AgentChangeSupport;

  constructor(private readonly deps: AgentChangeSetDeps) {
    this.support = new AgentChangeSupport({
      orgId: deps.orgId,
      approvals: deps.approvals,
      changes: deps.changes,
      audit: deps.audit,
      ...(deps.now === undefined ? {} : { now: deps.now }),
    });
  }

  async request(
    context: AgentChangeContext,
    input: AgentChangeSetInput,
  ): Promise<AgentChangeSetCatalogResult> {
    const reason = requireReason(input.reason);
    requireNonEmptyChanges(input.changes);
    const resolved = await resolveAgentTarget(this.deps.agents, this.deps.orgId, input.agentId);
    const caller = await requireAgentCaller(
      this.deps.agents,
      this.deps.orgId,
      context.callerAgentId,
    );
    const now = this.support.now();
    return await this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        await expireAgentChanges(this.deps.orgId, this.expiryDeps(), now.toISOString());
        const target = await this.requireTarget(resolved.id);
        const isSelf = target.id === caller.id;
        if (isSelf && !selfAdministrationEnabledOf(target.config)) {
          throw new SelfAdministrationDisabledException();
        }
        const targetActorId = isSelf
          ? null
          : await requireActiveOwner(this.deps.actors, this.deps.orgId, target);
        const built = await buildAgentChange(this.deps, target, input.changes);
        if (Object.keys(built.diff).length === 0) {
          throw new AgentValidationException(
            await this.noOpMessage(context, target, input.changes),
          );
        }
        const delta = await this.deltaOf(target, built.candidate);
        const changeId = crypto.randomUUID();
        const revertOf = isSelf ? await this.revertOfLastChange(target, built.diff) : null;
        if (isSelf && (revertOf !== null || !isExpansion(delta))) {
          return await this.applySelf({
            context,
            target,
            changeId,
            reason,
            built,
            delta,
            revertOf,
            appliedAt: now.toISOString(),
          });
        }
        const expiresAt = new Date(now.getTime() + AGENT_CHANGE_APPROVAL_TTL_MS).toISOString();
        const approval = await this.support.requestApproval({
          context,
          target,
          caller,
          changeId,
          reason,
          diff: built.diff,
          delta,
          expiresAt,
          targetActorId,
        });
        await this.insert({
          context,
          target,
          id: changeId,
          operation: 'update',
          status: 'pending_approval',
          reason,
          diff: built.diff,
          delta,
          approvalId: approval.id,
          appliedAt: null,
          expiresAt,
        });
        await this.support.audit(context, 'agent.change.requested', changeId, 'pending');
        return {
          changeId,
          status: 'pending_approval',
          effectiveFrom: 'after-approval',
          note: PENDING_NOTE,
          diff: built.diff,
          capabilityDelta: delta,
          approvalId: approval.id,
          expiresAt,
        };
      },
      'agent change request',
    );
  }

  /**
   * Switches the thread's mode binding. Always a pending owner approval: the run parks, and the
   * approval decision writes the binding before the next run starts.
   */
  async requestThreadMode(
    context: AgentChangeContext,
    input: ThreadModeSwitchInput,
  ): Promise<AgentChangeSetCatalogResult> {
    return await requestThreadModeChange(this.deps, this.support, context, input);
  }

  async requestThreadWorkspace(
    context: AgentChangeContext,
    input: ThreadWorkspaceSwitchInput,
  ): Promise<AgentChangeSetCatalogResult> {
    const workspace = this.deps.threadWorkspace;
    const threads = this.deps.threads;
    if (workspace === undefined || threads === undefined) {
      throw new AgentValidationException('thread workspace switching is unavailable on this host');
    }
    return await requestThreadWorkspaceChange(
      { ...this.deps, threads, workspace },
      this.support,
      context,
      input,
    );
  }

  private async applySelf(input: {
    context: AgentChangeContext;
    target: AgentRecord;
    changeId: string;
    reason: string;
    built: BuiltAgentChange;
    delta: CapabilityDelta;
    revertOf: string | null;
    appliedAt: string;
  }): Promise<AgentChangeSetCatalogResult> {
    await this.deps.agents.update(
      this.deps.orgId,
      input.target.id,
      patchFromValues(input.target, valuesOf(input.built.diff, 'after')),
    );
    await this.insert({
      context: input.context,
      target: input.target,
      id: input.changeId,
      operation: 'update',
      status: 'applied',
      reason: input.reason,
      diff: input.built.diff,
      delta: input.delta,
      approvalId: null,
      appliedAt: input.appliedAt,
    });
    await this.support.audit(input.context, 'agent.change.applied', input.changeId);
    return {
      changeId: input.changeId,
      status: 'applied',
      effectiveFrom: 'next-run',
      note:
        input.revertOf === null
          ? APPLIED_NOTE
          : `reverts change ${input.revertOf}; ${APPLIED_NOTE}`,
      diff: input.built.diff,
      capabilityDelta: input.delta,
    };
  }

  private async requireTarget(agentId: string): Promise<AgentRecord> {
    const target = await this.deps.agents.findById(this.deps.orgId, agentId);
    if (target === undefined) {
      throw new AgentNotFoundException(agentId);
    }
    return target;
  }

  private async noOpMessage(
    context: AgentChangeContext,
    target: AgentRecord,
    changes: AgentChangeSetChanges,
  ): Promise<string> {
    if (changes.modeId === undefined) {
      return NO_OP_MESSAGE;
    }
    const threads = this.deps.threads;
    if (context.threadId !== null && threads !== undefined) {
      const thread = await threads.findById(this.deps.orgId, context.threadId);
      const runMode = thread === undefined ? undefined : runModeOf(thread);
      if (runMode !== undefined) {
        return `your agent-level mode is already ${target.defaultModeId ?? 'none'}; this thread binds mode "${runMode}" via thread settings — switch the thread mode with modes action "switch", not via agent_change_set`;
      }
    }
    return `${NO_OP_MESSAGE} (changes.modeId equals the agent's stored mode)`;
  }

  private async revertOfLastChange(
    target: AgentRecord,
    diff: AgentChangeDiff,
  ): Promise<string | null> {
    const lastApplied = await this.deps.changes.lastSelfAppliedChange(this.deps.orgId, target.id);
    if (lastApplied === null) {
      return null;
    }
    const currentValues: Record<string, unknown> = {};
    for (const field of Object.keys(diff)) {
      currentValues[field] = currentValueOf(target, field);
    }
    return selfRevertOf(lastApplied, diff, currentValues, jsonEqual);
  }

  private expiryDeps() {
    return {
      changes: this.deps.changes,
      cancelApproval: this.deps.cancelApproval,
      audit: this.deps.audit,
    };
  }

  private async deltaOf(before: AgentRecord, after: AgentRecord): Promise<CapabilityDelta> {
    const [beforeSnapshot, afterSnapshot] = await Promise.all([
      this.deps.snapshotOf(before),
      this.deps.snapshotOf(after),
    ]);
    return capabilityDeltaOf(beforeSnapshot, afterSnapshot);
  }

  private async insert(input: AgentChangeInsertDraft): Promise<void> {
    await this.support.insert({
      id: input.id,
      orgId: this.deps.orgId,
      agentId: input.target.id,
      actorKind: 'agent',
      actorId: input.context.callerAgentId,
      runId: input.context.runId,
      threadId: input.context.threadId,
      operation: input.operation,
      status: input.status,
      reason: input.reason,
      diff: input.diff,
      capabilityDelta: input.delta,
      approvalId: input.approvalId,
      expiresAt: input.expiresAt ?? null,
      requestedAt: this.support.now().toISOString(),
      appliedAt: input.appliedAt,
      revertedAt: null,
    });
  }
}
