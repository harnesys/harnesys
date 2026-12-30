import { Injectable, Logger, ValidationException } from '@harnesys/brix';
import type {
  ApprovalDecisionScope,
  ApprovalOption,
  ApprovalRule,
  ApprovalStatus,
  DecideApprovalBody,
  DecideApprovalResponse,
} from '@harnesys/contracts';
import { RUN_TERMINAL_STATUSES, type RunRecord } from 'harnesys';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ApprovalNotFoundException } from '../../domain/approval/approval.error.ts';
import type {
  ActingActor,
  ApprovalRecord,
  ApprovalResumePlan,
} from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { EventClaimRecord } from '../../domain/fleet/event-claim.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { NodeCommandQueuePort } from '../../domain/fleet/node-command-queue.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import { settleAgentChangeApproval } from './agent-change-park.ts';
import { ApprovalApplyRegistry } from './approval-apply.registry.ts';
import { extensionOf, resumeDecisionOf, resumePayloadOf } from './approval-resume-plan.ts';
import { type ApprovalPersistDeps, persistDecision } from './persist-decision.ts';
import { shellRulePatternsOf } from './persist-shell-rule.ts';

export interface DecideApprovalRequest {
  orgId: string;
  approvalId: string;
  body: DecideApprovalBody;
  acting: ActingActor;
}

interface ApprovalResumeInput {
  row: ApprovalRecord;
  plan: ApprovalResumePlan;
  note?: string;
}

@Injectable()
export class DecideApprovalUseCase {
  private readonly log: Logger;

  constructor(
    private readonly store: ApprovalStorePort,
    private readonly events: ApprovalEventsPort,
    private readonly authority: ApprovalAuthorityPort,
    private readonly rules: PermissionRuleStorePort,
    private readonly executor: LocalExecutorPort,
    private readonly claims: EventClaimPort,
    private readonly commands: NodeCommandQueuePort,
    private readonly hub: FleetHubPort,
    private readonly agents: AgentRegistryPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly fileRules: FileAccessRulePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly sourceLocation: SourceLocationPort,
    logger: Logger,
    private readonly transactions: OrgTransactionPort | undefined = undefined,
    private readonly applyRegistry: ApprovalApplyRegistry = new ApprovalApplyRegistry(),
  ) {
    this.log = logger.child('decide-approval');
  }

  async execute(request: DecideApprovalRequest): Promise<DecideApprovalResponse> {
    const row = await this.store.get(request.orgId, request.approvalId);
    if (!row) {
      throw new ApprovalNotFoundException(request.approvalId);
    }
    const actor = await this.authority.requireDecisionActor(request.orgId, request.acting, row);
    const decision = request.body.decision;
    if (row.kind === 'agent_change') {
      return await this.decideAgentChange(request, row, actor.id, decision);
    }
    const rule =
      decision === 'approve' || decision === 'block_path' ? request.body.rule : undefined;
    if (rule && rule.kind !== 'file-path') {
      shellRulePatternsOf(rule);
    }
    const extend = extensionOf(request.body, row);
    const scope = request.body.scope ?? (decision === 'approve_once' ? 'once' : undefined);
    const plan: ApprovalResumePlan = {
      decision: resumeDecisionOf(decision),
      ...(extend === undefined ? {} : { extend }),
      ...(scope === undefined ? {} : { scope }),
    };
    let winner = false;
    let status: ApprovalStatus = row.status;
    let decided = row;
    const work = async (): Promise<void> => {
      const result = await this.store.decide(request.orgId, {
        approvalId: request.approvalId,
        decision,
        surface: request.body.surface,
        decidedByActorId: actor.id,
        resume: plan,
        ...(request.body.note === undefined ? {} : { note: request.body.note }),
      });
      winner = result.winner;
      status = result.status;
      if (!winner) {
        return;
      }
      decided = (await this.store.get(request.orgId, request.approvalId)) ?? row;
      await this.persistRule(request.orgId, decided, decision, rule, scope);
    };
    await (this.transactions?.runInTransaction(request.orgId, work, 'approval decision') ?? work());
    if (!winner) {
      const current = await this.store.get(request.orgId, request.approvalId);
      const resumeState = current?.resumeState === 'applied' ? 'applied' : 'decided';
      return {
        winner: false,
        status: current?.status ?? status,
        resumed: resumeState === 'applied',
        resumeState,
      };
    }
    this.events.emit(request.orgId, { type: 'decided', approval: decided });
    const resumeState = await this.resume(request.orgId, {
      row: decided,
      plan,
      note: request.body.note,
    });
    return { winner: true, status, resumed: resumeState === 'applied', resumeState };
  }

  private async decideAgentChange(
    request: DecideApprovalRequest,
    row: ApprovalRecord,
    decidedByActorId: string,
    decision: ApprovalOption,
  ): Promise<DecideApprovalResponse> {
    if (decision === 'close') {
      throw new ValidationException('agent_change approvals support approve or deny only');
    }
    if (decision === 'approve_once') {
      throw new ValidationException('agent_change approvals support approve or deny only');
    }
    const handler = this.applyRegistry.get('agent_change');
    if (handler === undefined) {
      throw new Error('agent change approval apply handler is not registered');
    }
    await handler.assertDecidable?.(request.orgId, row);
    const denying = decision === 'deny' || decision === 'block_path';
    const work = async (): Promise<DecideApprovalResponse> => {
      const result = await this.store.decide(request.orgId, {
        approvalId: request.approvalId,
        decision,
        surface: request.body.surface,
        decidedByActorId,
        ...(request.body.note === undefined ? {} : { note: request.body.note }),
      });
      if (!result.winner) {
        return { winner: false, status: result.status, resumed: false, resumeState: 'decided' };
      }
      const decided = (await this.store.get(request.orgId, request.approvalId)) ?? row;
      if (denying) {
        await handler.applyDenied(request.orgId, decided);
      } else {
        await handler.applyApproved(request.orgId, decided);
      }
      await this.store.markResumeApplied(request.orgId, request.approvalId);
      this.events.emit(request.orgId, { type: 'decided', approval: decided });
      return {
        winner: true,
        status: result.status,
        resumed: false,
        resumeState: denying ? 'decided' : 'applied',
      };
    };
    const response =
      this.transactions === undefined
        ? await work()
        : await this.transactions.runInTransaction(request.orgId, work, 'agent change decision');
    if (response.winner) {
      const decided = await this.store.get(request.orgId, request.approvalId);
      if (decided !== null) {
        const settled = await settleAgentChangeApproval({
          orgId: request.orgId,
          approval: decided,
          executor: this.executor,
          logger: this.log,
        });
        if (settled === 'pending') {
          this.log.info(
            { orgId: request.orgId, approvalId: request.approvalId, runId: decided.runId },
            'agent change decision recorded; park settles on the next sweep',
          );
        }
      }
    }
    return response;
  }

  private async persistRule(
    orgId: string,
    decided: ApprovalRecord,
    decision: ApprovalOption,
    rule: ApprovalRule | undefined,
    scope: ApprovalDecisionScope | undefined,
  ): Promise<void> {
    const deps: ApprovalPersistDeps = {
      orgId,
      agents: this.agents,
      modes: this.modes,
      fileRules: this.fileRules,
      rules: this.rules,
      machineConfig: this.machineConfig,
      sourceLocation: this.sourceLocation,
    };
    await persistDecision(deps, {
      agentId: decided.agentId,
      decision,
      rule,
      scope,
      file: decided.context.file,
      ops: decided.context.ops,
      networkHost: decided.context.network?.host,
      decidedBy: decided.decidedBy ?? undefined,
    });
  }

  private async resume(orgId: string, input: ApprovalResumeInput): Promise<'decided' | 'applied'> {
    const rec = await this.runRecord(orgId, input.row.runId);
    if (rec !== null && RUN_TERMINAL_STATUSES.has(rec.status)) {
      return 'decided';
    }
    if (rec?.parentRunId !== undefined) {
      const applied = await this.executor.resumeDelegatedApproval({
        orgId,
        runId: input.row.runId,
        interruptId: input.row.interruptId,
        plan: input.plan,
        ...(input.note === undefined ? {} : { note: input.note }),
      });
      if (applied) {
        await this.store.markResumeApplied(orgId, input.row.id);
        return 'applied';
      }
      this.log.info(
        { orgId, runId: input.row.runId, interruptId: input.row.interruptId },
        'approval resume: no live delegated waiter, falling back to local resume',
      );
    }
    const claim = await this.claims.findByRun(orgId, input.row.runId);
    if (claim !== null) {
      if (claimAlive(claim)) {
        await this.enqueueRemoteResume(orgId, input, claim.nodeId);
      }
      return 'decided';
    }
    return this.resumeLocal(orgId, input);
  }

  private async runRecord(orgId: string, runId: string): Promise<RunRecord | null> {
    try {
      return await (await this.executor.lifecycle(orgId)).get(runId);
    } catch (error) {
      this.log.debug(
        { orgId, runId, error: error instanceof Error ? error.message : String(error) },
        'approval resume: run status unavailable',
      );
      return null;
    }
  }

  private async enqueueRemoteResume(
    orgId: string,
    input: ApprovalResumeInput,
    nodeId: string,
  ): Promise<void> {
    const { row, plan, note } = input;
    const command: WorkerCommand = {
      type: 'APPROVAL_RESUME',
      approvalId: row.id,
      runId: row.runId,
      interruptId: row.interruptId,
      decision: plan.decision,
      ...(plan.extend === undefined ? {} : { extend: plan.extend }),
      ...(plan.scope === undefined ? {} : { scope: plan.scope }),
      ...(note === undefined ? {} : { note }),
    };
    await this.commands.enqueue(orgId, nodeId, command);
    await this.hub.routeCommand(orgId, nodeId, command);
  }

  private async resumeLocal(
    orgId: string,
    input: ApprovalResumeInput,
  ): Promise<'decided' | 'applied'> {
    const { row, plan, note } = input;
    if (!row.threadId) {
      return 'decided';
    }
    try {
      const lifecycle = await this.executor.lifecycle(orgId);
      const run = await lifecycle.get(row.runId);
      if (!run?.agentId) {
        this.log.warn(
          { orgId, runId: row.runId, interruptId: row.interruptId },
          'approval resume skipped: run has no agent',
        );
        return 'decided';
      }
      if (RUN_TERMINAL_STATUSES.has(run.status)) {
        this.log.info(
          { orgId, runId: row.runId, interruptId: row.interruptId, status: run.status },
          'approval resume skipped: run is terminal',
        );
        return 'decided';
      }
      const session = await this.executor.sessionFor(orgId, row.threadId, run.agentId);
      if (plan.decision === 'deny') {
        await session.reject(row.runId, row.interruptId, { note });
      } else {
        await session.respond(
          row.runId,
          row.interruptId,
          resumePayloadOf(plan.decision, plan.extend, plan.scope),
        );
      }
      await this.store.markResumeApplied(orgId, row.id);
      return 'applied';
    } catch (err) {
      const code = (err as { code?: string }).code ?? 'unknown';
      this.log.warn(
        { err, orgId, runId: row.runId, interruptId: row.interruptId, code },
        `approval resume failed: run ${row.runId} did not accept decision '${plan.decision}' (${code})`,
      );
      return 'decided';
    }
  }
}

function claimAlive(claim: EventClaimRecord): boolean {
  return claim.doneAt === null && claim.leaseUntil > new Date().toISOString();
}
