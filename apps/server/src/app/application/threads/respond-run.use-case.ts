// biome-ignore-all lint/style/noExcessiveLinesPerFile: run response routing, approval persistence and remote forwarding stay together
import { Injectable } from '@harnesys/brix';
import {
  type ApprovalDecisionScope,
  type ApprovalRule,
  ApprovalRuleSchema,
  type RejectRunBody,
  type RespondRunBody,
  type RespondRunResponse,
} from '@harnesys/contracts';
import type { RunRecord } from 'harnesys';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type {
  ActingActor,
  ApprovalRecord,
  ApprovalSurface,
} from '../../domain/approval/approval.ts';
import { ApprovalAuthorityPort } from '../../domain/approval/approval-authority.port.ts';
import { ApprovalEventsPort } from '../../domain/approval/approval-events.port.ts';
import { ApprovalStorePort } from '../../domain/approval/approval-store.port.ts';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import type { WorkerCommand } from '../../domain/fleet/worker-command.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { PermissionRuleStorePort } from '../../domain/permissions/permission-rule-store.port.ts';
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
  persistFileDecision,
  persistShellDecision,
  scopePersistsRule,
} from '../approvals/persist-decision.ts';
import { recordOperationRules } from '../approvals/record-operation-rules.ts';
import {
  closeApprovalFromReject,
  closeApprovalFromRespond,
  isRecord,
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
  ) {}

  async execute(request: RespondRunRequest): Promise<RespondRunResponse> {
    const asserted = await this.assertRun(request);
    const agentId = requireRunAgent(asserted.rec);
    const decision = await this.authorizeApproval(request);
    assertResumableApproval(decision);
    await this.persistApprovedRule(agentId, request, decision?.row ?? null);
    if (
      await this.routeRemote(request.orgId, request.runId, asserted.rec, {
        askId: request.body.askId,
        action: 'respond',
        payload: request.body.payload,
        clientEventId: request.body.clientEventId,
      })
    ) {
      await closeApprovalFromRespond(
        { store: this.approvalStore, events: this.approvalEvents },
        request.orgId,
        decision,
        request.body.payload,
        request.surface,
      );
      return { ok: true };
    }
    const session = await this.executor.sessionFor(request.orgId, request.threadId, agentId);
    try {
      await session.respond(request.runId, request.body.askId, request.body.payload, {
        clientEventId: request.body.clientEventId,
      });
    } catch (error) {
      throw mapRunError(request.runId, error);
    }
    await closeApprovalFromRespond(
      { store: this.approvalStore, events: this.approvalEvents },
      request.orgId,
      decision,
      request.body.payload,
      request.surface,
    );
    return { ok: true };
  }

  async reject(request: RejectRunRequest): Promise<RespondRunResponse> {
    const asserted = await this.assertRun(request);
    const agentId = requireRunAgent(asserted.rec);
    const decision = await this.authorizeApproval(request);
    assertResumableApproval(decision);
    if (
      await this.routeRemote(request.orgId, request.runId, asserted.rec, {
        askId: request.body.askId,
        action: 'reject',
        note: request.body.note,
        clientEventId: request.body.clientEventId,
      })
    ) {
      await closeApprovalFromReject(
        { store: this.approvalStore, events: this.approvalEvents },
        request.orgId,
        decision,
        request.surface,
      );
      return { ok: true };
    }
    const session = await this.executor.sessionFor(request.orgId, request.threadId, agentId);
    try {
      await session.reject(request.runId, request.body.askId, {
        note: request.body.note,
        clientEventId: request.body.clientEventId,
      });
    } catch (error) {
      throw mapRunError(request.runId, error);
    }
    await closeApprovalFromReject(
      { store: this.approvalStore, events: this.approvalEvents },
      request.orgId,
      decision,
      request.surface,
    );
    return { ok: true };
  }

  private async authorizeApproval(
    request: RespondRunRequest | RejectRunRequest,
  ): Promise<{ row: ApprovalRecord; actor: ActorRecord } | null> {
    const row = await this.approvalStore.getByRunInterrupt(
      request.orgId,
      request.runId,
      request.body.askId,
    );
    if (row === null) {
      return null;
    }
    const actor = await this.authority.requireDecisionActor(request.orgId, request.acting, row);
    return { row, actor };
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

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: approval rules cover file, shell, operation and harness tool grants
  private async persistApprovedRule(
    runAgentId: string,
    request: RespondRunRequest,
    row: ApprovalRecord | null,
  ): Promise<void> {
    const payload = request.body.payload;
    if (!isRecord(payload)) {
      return;
    }
    const blockPath = payload.approved === false && payload.blockPath === true;
    if (payload.approved !== true && !blockPath) {
      return;
    }
    const parsed = ApprovalRuleSchema.safeParse(payload.rule);
    const rule: ApprovalRule | undefined = parsed.success ? parsed.data : undefined;
    const scope = decisionScopeOf(payload.scope);
    if (!scopePersistsRule(scope, rule)) {
      return;
    }
    const orgId = request.orgId;
    const deps = {
      orgId,
      agents: this.agents,
      modes: this.modes,
      fileRules: this.fileRules,
      rules: this.rules,
      machineConfig: this.machineConfig,
      sourceLocation: this.sourceLocation,
    };
    const file = row?.kind === 'file_access' ? row.context.file : undefined;
    if (file) {
      await persistFileDecision(deps, { agentId: runAgentId, file, blockPath, rule, scope });
      return;
    }
    if (payload.approved !== true) {
      return;
    }
    const ops = row?.context.ops;
    if (!rule && ops !== undefined && ops.length > 0) {
      await recordOperationRules(this.rules, orgId, {
        agentId: runAgentId,
        ops,
        decidedBy: 'web',
      });
      return;
    }
    if (rule && rule.kind !== 'file-path') {
      await persistShellDecision(deps, { agentId: runAgentId, rule, decidedBy: 'web' });
      return;
    }
    if (scope === 'always') {
      const toolName = await this.permissionAskToolName(request);
      const operation = toolName === undefined ? undefined : toolOperationRuleOf(toolName);
      if (operation !== undefined) {
        await recordOperationRules(this.rules, orgId, {
          agentId: runAgentId,
          ops: [operation],
          decidedBy: 'web',
        });
      }
    }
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
    await this.hub.routeCommand(claim.nodeId, command);
    return true;
  }
}

function requireRunAgent(rec: RunRecord): string {
  if (!rec.agentId) {
    throw new RunConflictException('run has no agent', { runId: rec.runId });
  }
  return rec.agentId;
}

function assertResumableApproval(
  decision: { row: ApprovalRecord; actor: ActorRecord } | null,
): void {
  if (decision?.row.kind === 'agent_change') {
    throw new ThreadValidationException(
      'this run is parked for a capability change decision; decide it from the approval card',
    );
  }
}

const DECISION_SCOPES: ReadonlySet<string> = new Set(['once', 'run', 'always']);

function decisionScopeOf(value: unknown): ApprovalDecisionScope | undefined {
  return typeof value === 'string' && DECISION_SCOPES.has(value)
    ? (value as ApprovalDecisionScope)
    : undefined;
}

function mapRunError(runId: string, error: unknown): Error {
  const code = (error as { code?: string } | null)?.code;
  if (code === 'unknown_run' || code === 'unknown_interrupt') {
    return new RunNotFoundException(runId);
  }
  if (code === 'already_resumed' || code === 'run_terminal' || code === 'lease_stale') {
    return new RunConflictException((error as Error).message, { runId });
  }
  if (code === 'resume_validation_failed') {
    return new ThreadValidationException((error as Error).message);
  }
  return error instanceof Error ? error : new RunConflictException('resume failed', { runId });
}

function toolOperationRuleOf(toolName: string): string | undefined {
  if (toolName.startsWith('mcp__harnesys__')) {
    const inner = toolName.slice('mcp__harnesys__'.length);
    return inner.length > 0 ? `tool:${inner}` : undefined;
  }
  if (toolName.startsWith('harnesys.')) {
    const inner = toolName.slice('harnesys.'.length);
    return inner.length > 0 ? `tool:${inner}` : undefined;
  }
  return `tool:${toolName}`;
}
