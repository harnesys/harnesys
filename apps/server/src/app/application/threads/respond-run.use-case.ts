// biome-ignore-all lint/style/noExcessiveLinesPerFile: run response routing, approval persistence and remote forwarding stay together
import { Injectable } from '@harnesys/brix';
import type {
  ApprovalOption,
  RejectRunBody,
  RespondRunBody,
  RespondRunResponse,
} from '@harnesys/contracts';
import type { RunRecord } from 'harnesys';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  ActingActor,
  ApprovalRecord,
  ApprovalResumePlan,
  ApprovalSurface,
} from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { APPROVAL_PARK_SOURCE_SET } from '../../domain/approval/park-observer.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  RunConflictException,
  RunNotFoundException,
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import {
  type ApprovalDecision,
  assertResumableApprovalRow,
  isRecord,
  mapRespondRunError,
  persistRespondApprovedRule,
  requireRunAgent,
  resolveDecisionFromPayload,
  resumePlanForRespond,
} from './respond-run-approval.ts';
import { assertRunResumable } from './run-resume-guard.ts';
import { ThreadAccessService } from './thread-access.service.ts';

export interface RespondRunRequest {
  orgId: string;
  threadId: string;
  runId: string;
  body: RespondRunBody;
  acting: ActingActor;
  surface: ApprovalSurface;
  principal?: Principal;
}

export interface RejectRunRequest {
  orgId: string;
  threadId: string;
  runId: string;
  body: RejectRunBody;
  acting: ActingActor;
  surface: ApprovalSurface;
  principal?: Principal;
}

@Injectable()
export class RespondRunUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly executor: LocalExecutorPort,
    private readonly claims: EventClaimPort,
    private readonly hub: FleetHubPort,
    private readonly agents: AgentRegistryPort,
    private readonly modes: ModePresetRegistryPort,
    private readonly approvalStore: ApprovalStorePort,
    private readonly approvalEvents: ApprovalEventsPort,
    private readonly authority: ApprovalAuthorityPort,
    private readonly rules: PermissionRuleStorePort,
    private readonly fileRules: FileAccessRulePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly access: ThreadAccessService,
    private readonly transactions: OrgTransactionPort,
  ) {}

  async execute(request: RespondRunRequest): Promise<RespondRunResponse> {
    const asserted = await this.assertRun(request);
    const agentId = requireRunAgent(asserted.rec);
    const decision = await this.authorizeApproval(request);
    let decidedApproval: ApprovalRecord | null = null;
    if (decision !== null) {
      const resolved = resolveDecisionFromPayload(request.body.payload, decision.row.kind);
      if (resolved === null) {
        throw new ThreadValidationException('approval decision payload is invalid');
      }
      decidedApproval = await this.commitApprovalDecision({
        request,
        agentId,
        decision,
        resolved,
        resume: resumePlanForRespond(resolved, request.body.payload),
        persistRules: true,
      });
      this.approvalEvents.emit(request.orgId, { type: 'decided', approval: decidedApproval });
    }
    if (
      await this.routeRemote(request.orgId, request.runId, asserted.rec, {
        askId: request.body.askId,
        action: 'respond',
        payload: request.body.payload,
        clientEventId: request.body.clientEventId,
      })
    ) {
      return { ok: true };
    }
    const session = await this.executor.sessionFor(request.orgId, request.threadId, agentId);
    try {
      await session.respond(request.runId, request.body.askId, request.body.payload, {
        clientEventId: request.body.clientEventId,
      });
    } catch (error) {
      throw mapRespondRunError(request.runId, error);
    }
    if (decidedApproval !== null) {
      await this.approvalStore.markResumeApplied(request.orgId, decidedApproval.id);
    }
    return { ok: true };
  }

  async reject(request: RejectRunRequest): Promise<RespondRunResponse> {
    const asserted = await this.assertRun(request);
    const agentId = requireRunAgent(asserted.rec);
    const decision = await this.authorizeApproval(request);
    let decidedApproval: ApprovalRecord | null = null;
    if (decision !== null) {
      decidedApproval = await this.commitApprovalDecision({
        request,
        agentId,
        decision,
        resolved: 'deny',
        resume: { decision: 'deny' },
        persistRules: false,
        ...(request.body.note === undefined ? {} : { note: request.body.note }),
      });
      this.approvalEvents.emit(request.orgId, { type: 'decided', approval: decidedApproval });
    }
    if (
      await this.routeRemote(request.orgId, request.runId, asserted.rec, {
        askId: request.body.askId,
        action: 'reject',
        note: request.body.note,
        clientEventId: request.body.clientEventId,
      })
    ) {
      return { ok: true };
    }
    const session = await this.executor.sessionFor(request.orgId, request.threadId, agentId);
    try {
      await session.reject(request.runId, request.body.askId, {
        note: request.body.note,
        clientEventId: request.body.clientEventId,
      });
    } catch (error) {
      throw mapRespondRunError(request.runId, error);
    }
    if (decidedApproval !== null) {
      await this.approvalStore.markResumeApplied(request.orgId, decidedApproval.id);
    }
    return { ok: true };
  }

  private async inspectInterruptSource(
    orgId: string,
    runId: string,
    askId: string,
  ): Promise<string | null> {
    const store = await this.executor.events(orgId);
    const events = await store.listByRun(runId);
    for (let i = events.length - 1; i >= 0; i -= 1) {
      const event = events[i];
      if (event !== undefined && event.type === 'ask' && event.askId === askId) {
        return event.source;
      }
    }
    return null;
  }

  private async authorizeApproval(
    request: RespondRunRequest | RejectRunRequest,
  ): Promise<ApprovalDecision | null> {
    const interruptSource = await this.inspectInterruptSource(
      request.orgId,
      request.runId,
      request.body.askId,
    );
    if (interruptSource === 'agent_change') {
      throw new ThreadValidationException(
        'this run is parked for a capability change decision; decide it from the approval card',
      );
    }
    const row = await this.approvalStore.getByRunInterrupt(
      request.orgId,
      request.runId,
      request.body.askId,
    );
    if (row === null) {
      const existing =
        (await this.approvalStore.findLatestByRunInterrupt?.(
          request.orgId,
          request.runId,
          request.body.askId,
        )) ?? null;
      if (existing !== null) {
        assertResumableApprovalRow(existing);
        throw new RunConflictException(
          `approval for interrupt ${request.body.askId} is already ${existing.status}`,
          { runId: request.runId, pendingAskId: request.body.askId },
        );
      }
      if (interruptSource !== null && APPROVAL_PARK_SOURCE_SET.has(interruptSource)) {
        throw new RunConflictException(
          `approval for interrupt ${request.body.askId} is not pending yet`,
          { runId: request.runId, pendingAskId: request.body.askId },
        );
      }
      return null;
    }
    assertResumableApprovalRow(row);
    const actor = await this.authority.requireDecisionActor(request.orgId, request.acting, row);
    return { row, actor };
  }

  private async commitApprovalDecision(input: {
    request: RespondRunRequest | RejectRunRequest;
    agentId: string;
    decision: ApprovalDecision;
    resolved: ApprovalOption;
    resume: ApprovalResumePlan;
    persistRules: boolean;
    note?: string;
  }): Promise<ApprovalRecord> {
    const { request, agentId, decision, resolved, resume, persistRules, note } = input;
    const outcome = await this.transactions.runInTransaction(
      request.orgId,
      async () => {
        const result = await this.approvalStore.decide(request.orgId, {
          approvalId: decision.row.id,
          decision: resolved,
          surface: request.surface,
          decidedByActorId: decision.actor.id,
          resume,
          ...(note === undefined ? {} : { note }),
        });
        if (!result.winner) {
          return { winner: false as const, status: result.status };
        }
        const decided =
          (await this.approvalStore.get(request.orgId, decision.row.id)) ?? decision.row;
        if (persistRules) {
          await persistRespondApprovedRule(
            {
              orgId: request.orgId,
              agents: this.agents,
              modes: this.modes,
              fileRules: this.fileRules,
              rules: this.rules,
              machineConfig: this.machineConfig,
              sourceLocation: this.sourceLocation,
            },
            {
              runAgentId: agentId,
              payload: (request as RespondRunRequest).body.payload,
              row: decided,
              permissionAskToolName: () => this.permissionAskToolName(request as RespondRunRequest),
            },
          );
        }
        return { winner: true as const, approval: decided };
      },
      'respond run approval decision',
    );
    if (!outcome.winner) {
      throw new RunConflictException(
        `approval for interrupt ${request.body.askId} is already ${outcome.status}`,
        { runId: request.runId, pendingAskId: request.body.askId },
      );
    }
    return outcome.approval;
  }

  private async assertRun(
    request: RespondRunRequest | RejectRunRequest,
  ): Promise<{ thread: ThreadRecord; rec: RunRecord }> {
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    if (request.principal) {
      await this.access.assertWrite(request.orgId, thread, request.principal);
    }
    const lifecycle = await this.executor.lifecycle(request.orgId);
    const rec = await lifecycle.get(request.runId);
    if (!rec || rec.threadId !== request.threadId) {
      throw new RunNotFoundException(request.runId);
    }
    assertRunResumable(rec, request.runId);
    return { thread, rec };
  }

  private async permissionAskToolName(request: RespondRunRequest): Promise<string | undefined> {
    try {
      const events = await this.executor.events(request.orgId);
      const list = await events.listByRun(request.runId);
      for (let index = list.length - 1; index >= 0; index -= 1) {
        const event = list[index] as Record<string, unknown> | undefined;
        if (event?.type !== 'ask' || event.askId !== request.body.askId) {
          continue;
        }
        const tool = isRecord(event.tool) ? event.tool : undefined;
        const name = tool?.name;
        return typeof name === 'string' && name.length > 0 ? name : undefined;
      }
    } catch {
      return undefined;
    }
    return undefined;
  }

  private async routeRemote(
    orgId: string,
    runId: string,
    rec: RunRecord,
    resume: {
      askId: string;
      action: 'respond' | 'reject';
      payload?: unknown;
      note?: string;
      clientEventId?: string;
    },
  ): Promise<boolean> {
    const claim = await this.claims.findByRun(orgId, runId);
    const now = new Date().toISOString();
    if (!claim || claim.doneAt !== null || claim.leaseUntil <= now) {
      return false;
    }
    const command: WorkerCommand = {
      type: 'WORK_ASK_RESUME',
      runId,
      askId: resume.askId,
      action: resume.action,
      threadId: rec.threadId,
      relayLastSeq: rec.lastSeq,
      leaseEpoch: claim.leaseEpoch,
      ...(resume.action === 'respond' ? { payload: resume.payload } : { note: resume.note }),
      ...(resume.clientEventId !== undefined ? { clientEventId: resume.clientEventId } : {}),
    };
    await this.hub.routeCommand(orgId, claim.nodeId, command);
    return true;
  }
}
