import type {
  AgentChangeContext,
  AgentChangeDiff,
  AgentChangeSetInput,
  AgentChangeSetResult,
  AgentChangeStatus,
  CapabilityDelta,
} from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
import { type AgentRecord, selfAdministrationEnabledOf } from '../../domain/agent/agent.ts';
import {
  AGENT_CHANGE_APPROVAL_TTL_MS,
  SelfAdministrationDisabledException,
} from '../../domain/agent/agent-change.ts';
import {
  type AgentCapabilitySnapshot,
  capabilityDeltaOf,
  isExpansion,
} from '../../domain/agent/agent-change-gate.ts';
import { AgentChangeStorePort } from '../../domain/agent/agent-change-store.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ToolPackResolverPort } from '../../domain/agent/tool-pack-resolver.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import type { ApprovalRequester } from '../approvals/approval-request.service.ts';
import { expireAgentChanges } from './agent-change-apply.service.ts';
import {
  AgentChangeSupport,
  requireActiveOwner,
  requireAgentCaller,
  requireNonEmptyChanges,
  requireReason,
  resolveAgentTarget,
} from './agent-change-input.ts';
import { buildAgentChange, patchFromValues, valuesOf } from './agent-change-patch.ts';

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
  ): Promise<AgentChangeSetResult> {
    const reason = requireReason(input.reason);
    requireNonEmptyChanges(input.changes);
    const target = await resolveAgentTarget(this.deps.agents, this.deps.orgId, input.agentId);
    const caller = await requireAgentCaller(
      this.deps.agents,
      this.deps.orgId,
      context.callerAgentId,
    );
    if (target.id === caller.id && !selfAdministrationEnabledOf(target.config)) {
      throw new SelfAdministrationDisabledException();
    }
    const targetActorId =
      target.id === caller.id
        ? null
        : await requireActiveOwner(this.deps.actors, this.deps.orgId, target);
    const now = this.support.now();
    return await this.deps.transactions.runInTransaction(
      this.deps.orgId,
      async () => {
        await expireAgentChanges(this.deps.orgId, this.expiryDeps(), now.toISOString());
        const built = await buildAgentChange(this.deps, target, input.changes);
        if (Object.keys(built.diff).length === 0) {
          throw new AgentValidationException('agent change set does not modify the agent');
        }
        const delta = await this.deltaOf(target, built.candidate);
        const changeId = crypto.randomUUID();
        if (target.id === caller.id && !isExpansion(delta)) {
          const appliedAt = now.toISOString();
          await this.deps.agents.update(
            this.deps.orgId,
            target.id,
            patchFromValues(target, valuesOf(built.diff, 'after')),
          );
          await this.insert({
            context,
            target,
            id: changeId,
            operation: 'update',
            status: 'applied',
            reason,
            diff: built.diff,
            delta,
            approvalId: null,
            appliedAt,
          });
          await this.support.audit(context, 'agent.change.applied', changeId);
          return { changeId, status: 'applied', diff: built.diff, capabilityDelta: delta };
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
          diff: built.diff,
          capabilityDelta: delta,
          approvalId: approval.id,
          expiresAt,
        };
      },
      'agent change request',
    );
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
