import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { AcceptedRunResponse, RunEnvironment, SendThreadRunBody } from '@harnesys/contracts';
import { AGENT_SANDBOX_POLICY_CONFIG_KEY, optionalSandboxPolicy } from '@harnesys/contracts';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { EventClaimPort } from '../../domain/fleet/event-claim.port.ts';
import { FleetHubPort } from '../../domain/fleet/fleet-hub.port.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import type { PlacementResult } from '../../domain/fleet/placement.ts';
import { RunAdmissionPort } from '../../domain/fleet/run-admission.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { IssueThreadRunGatePort } from '../../domain/issue/issue-thread-run-gate.port.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { AttachmentRepositoryPort } from '../../domain/thread/attachment-repository.port.ts';
import { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';
import {
  ThreadNotFoundException,
  ThreadValidationException,
} from '../../domain/thread/thread.error.ts';
import type { ThreadRecord } from '../../domain/thread/thread.ts';
import { ThreadMemberRepositoryPort } from '../../domain/thread/thread-member-repository.port.ts';
import { ThreadReadStateRepositoryPort } from '../../domain/thread/thread-read-state-repository.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';
import { UsagePort } from '../../domain/usage/usage-port.ts';
import { AdmitRunCapacityUseCase } from '../fleet/admit-run-capacity.use-case.ts';
import { IssueRemoteRunUseCase } from '../fleet/issue-remote-run.use-case.ts';
import { IssueWaitingRunUseCase } from '../fleet/issue-waiting-run.use-case.ts';
import { GetEffectiveSkillsUseCase } from '../skills/get-effective-skills.use-case.ts';
import { requestedSkillsBlock } from '../skills/requested-skills.ts';
import { assertStepDailyBudget } from '../usage/assert-daily-budget.ts';
import { markThreadSenderRead } from './mark-thread-sender-read.ts';
import type { ResolveRunEnvironmentDeps } from './resolve-run-environment.ts';
import { resolveRunEnvironment } from './resolve-run-environment.ts';
import { resolveRunPlacement } from './resolve-run-placement.ts';
import {
  assertRunStart,
  attributedRun,
  auditRunStart,
  type RunStartAttribution,
} from './run-attribution.ts';
import { mapSendError, resolveAttachmentsOf } from './send-thread-attachments.ts';
import {
  dispatchPlacedRun,
  type RunDispatchHooks,
  type SendThreadRunResult,
} from './send-thread-dispatch.ts';
import { SendThreadMessageUseCase } from './send-thread-message.use-case.ts';
import { sendGroupBranch, sendUnaddressedBranch } from './send-thread-run-branches.ts';
import {
  assertRequestedSkills,
  authorizeThreadSend,
  requireRunnableAgent,
  resolveThreadResponders,
} from './send-thread-run-helpers.ts';
import { notifyRunMentions } from './send-thread-run-mentions.ts';
import { type WorkspaceIntent, workspaceIntentOf } from './send-thread-workspace.ts';
import { ThreadAccessService } from './thread-access.service.ts';
import { ThreadBroadcastNotifier } from './thread-broadcast.notifier.ts';
import { ThreadMentionNotifier } from './thread-mention.notifier.ts';
import { loadThreadRoster } from './thread-roster.helpers.ts';
import { applyDerivedThreadTitle } from './thread-title.ts';
import { ThreadWorkspaceService } from './thread-workspace.service.ts';

export interface SendThreadRunRequest {
  orgId: string;
  threadId: string;
  body: SendThreadRunBody;
  attribution: RunStartAttribution;
  principal?: Principal;
  issueRuleProfileId?: string | null;
  priority?: number;
  trigger?: { kind: 'chat' | 'issue' | 'schedule' | 'webhook' | 'connector'; id: string };
  expiresAt?: string | null;
  branch?: string;
  workspacePrimaryAllows?: boolean;
  runId?: string;
  triggerInstanceId?: string;
}

@Injectable()
export class SendThreadRunUseCase {
  constructor(
    private readonly threads: ThreadRepositoryPort,
    private readonly attachments: AttachmentRepositoryPort,
    readonly _layout: HostFsLayoutPort,
    private readonly agents: AgentRegistryPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly hub: FleetHubPort,
    private readonly claims: EventClaimPort,
    private readonly executor: LocalExecutorPort,
    private readonly audit: OrgAudit,
    private readonly admit: AdmitRunCapacityUseCase,
    private readonly admission: RunAdmissionPort,
    private readonly issueRemote: IssueRemoteRunUseCase,
    private readonly issueWaiting: IssueWaitingRunUseCase,
    private readonly effectiveSkills: GetEffectiveSkillsUseCase,
    private readonly usage: UsagePort,
    private readonly orgSettings: OrgSettingsPort,
    private readonly threadMembers: ThreadMemberRepositoryPort,
    private readonly users: UserRepository,
    private readonly sendMessage: SendThreadMessageUseCase,
    private readonly events: EventBusPort,
    private readonly access: ThreadAccessService,
    private readonly workspace: ThreadWorkspaceService,
    private readonly readStates: ThreadReadStateRepositoryPort,
    private readonly actors: ActorDirectoryPort,
    private readonly mentions: ThreadMentionNotifier,
    private readonly runGate: IssueThreadRunGatePort,
    private readonly notifier: ThreadBroadcastNotifier,
  ) {}

  async execute(request: SendThreadRunRequest): Promise<AcceptedRunResponse> {
    return (await this.executeWithDeferral(request)).accepted;
  }

  async executeWithDeferral(
    request: SendThreadRunRequest,
    hooks: RunDispatchHooks = {},
  ): Promise<SendThreadRunResult> {
    assertRunStart(request.attribution);
    const thread = await this.threads.findById(request.orgId, request.threadId);
    if (!thread) {
      throw new ThreadNotFoundException(request.threadId);
    }
    await authorizeThreadSend(this.access, request, thread);
    await this.assertThreadRunnable(request.orgId, thread);
    const roster = await loadThreadRoster(
      { members: this.threadMembers, actors: this.actors },
      request.orgId,
      thread.id,
    );
    const resolution = await resolveThreadResponders({
      orgId: request.orgId,
      thread,
      body: request.body,
      roster,
      agents: this.agents,
    });
    const branchDeps = {
      attachments: this.attachments,
      users: this.users,
      actors: this.actors,
      layout: this._layout,
      sendMessage: this.sendMessage,
    };
    if (thread.kind === 'group') {
      const stored = await sendGroupBranch(branchDeps, request, thread, resolution);
      await this.markSenderRead(request);
      return { accepted: stored, deferral: null };
    }
    const [agentId] = resolution.agentIds;
    if (agentId === undefined || resolution.message !== undefined) {
      const stored = await sendUnaddressedBranch(branchDeps, request, thread, resolution.message);
      await this.markSenderRead(request);
      return { accepted: stored, deferral: null };
    }
    const agent = await requireRunnableAgent(this.agents, request.orgId, agentId);
    const settings = await this.orgSettings.load(request.orgId);
    await assertStepDailyBudget({
      usage: this.usage,
      orgId: request.orgId,
      agent,
      timezone: settings.timezone,
      orgDailyBudgetUsd: settings.orgDailyBudgetUsd,
    });
    const intent = await workspaceIntentOf(
      { workspace: this.workspace },
      request.orgId,
      thread,
      request.body,
    );
    const { decision, environment } = await this.prepareDispatch(request, thread, agent, intent);
    const resolvedAttachments = await resolveAttachmentsOf(
      this.attachments,
      request.orgId,
      request.threadId,
      request.body.attachmentIds,
      this._layout.threadDir(request.orgId, request.threadId),
    );
    const requestedSkills = [...new Set(request.body.skills ?? [])];
    await assertRequestedSkills(this.effectiveSkills, request.orgId, agent.id, requestedSkills);
    const runText =
      requestedSkills.length > 0
        ? `${requestedSkillsBlock(requestedSkills)}\n\n${request.body.text ?? ''}`
        : request.body.text;

    try {
      const dispatched = await dispatchPlacedRun(
        {
          admit: this.admit,
          admission: this.admission,
          attachments: this.attachments,
          executor: this.executor,
          issueRemote: this.issueRemote,
          issueWaiting: this.issueWaiting,
          machineConfig: this.machineConfig,
        },
        {
          request,
          thread,
          agent,
          decision,
          attachments: resolvedAttachments,
          requestedSkills,
          runText,
          environment,
        },
        hooks,
      );
      const accepted = dispatched.accepted;
      await auditRunStart(this.audit, {
        orgId: request.orgId,
        runId: accepted.runId,
        attribution: attributedRun(
          request.attribution,
          decision.kind === 'unavailable' ? null : decision.nodeId,
        ),
        triggerId: request.trigger?.id ?? request.threadId,
      });
      const worktreeId =
        environment.anchor?.kind === 'source' ? environment.anchor.worktreeId : undefined;
      if (worktreeId !== undefined) {
        await this.worktrees.setActiveRunId(
          request.orgId,
          worktreeId,
          accepted.runId,
          new Date().toISOString(),
        );
      }
      const retitled = await applyDerivedThreadTitle({
        threads: this.threads,
        orgId: request.orgId,
        thread,
        text: request.body.text,
      });
      if (retitled) {
        await this.notifier.publishThread(request.orgId, retitled);
      }
      await notifyRunMentions(
        { users: this.users, actors: this.actors, mentions: this.mentions },
        request,
        thread,
        accepted.runId,
      );
      await this.threads.touch(request.orgId, thread.id);
      await this.markSenderRead(request);
      this.events.publish(request.orgId, 'platform:runs:started', {
        orgId: request.orgId,
        threadId: request.threadId,
        runId: accepted.runId,
        agentId: agent.id,
        trigger: request.trigger ?? { kind: 'chat', id: request.threadId },
      });
      return dispatched;
    } catch (error) {
      throw mapSendError(error);
    }
  }

  private async assertThreadRunnable(orgId: string, thread: ThreadRecord): Promise<void> {
    if ((thread.archivedAt ?? null) !== null) {
      throw new ThreadValidationException(
        `thread ${thread.id} is archived; restore the thread before starting a run`,
      );
    }
    if (!(await this.runGate.canStartRun(orgId, thread.id))) {
      throw new ThreadValidationException(
        `thread ${thread.id} belongs to a closed or archived issue; reopen or restore the issue before starting a run`,
      );
    }
  }

  private markSenderRead(request: SendThreadRunRequest): Promise<void> {
    return markThreadSenderRead({
      orgId: request.orgId,
      threadId: request.threadId,
      userId: request.attribution.startedByUserId,
      actors: this.actors,
      readStates: this.readStates,
    });
  }

  private async prepareDispatch(
    request: SendThreadRunRequest,
    thread: ThreadRecord,
    agent: AgentRecord,
    intent: WorkspaceIntent,
  ): Promise<{ decision: PlacementResult; environment: RunEnvironment }> {
    const runEnvironmentDeps: ResolveRunEnvironmentDeps = {
      orgId: request.orgId,
      threads: this.threads,
      agents: this.agents,
      sources: this.sources,
      worktrees: this.worktrees,
      layout: this._layout,
      localHostId: this.machineConfig.get().id,
    };
    const explicitBranch = intent.branch ?? request.branch;
    const environmentInput = {
      threadId: thread.id,
      agentId: agent.id,
      ...(intent.workspaceRef !== undefined ? { explicit: intent.workspaceRef } : {}),
      ...(explicitBranch !== undefined ? { branch: explicitBranch } : {}),
      issue: request.trigger?.kind === 'issue' || thread.kind === 'issue',
      primaryAllows: request.workspacePrimaryAllows,
    };
    const preContainer = await resolveRunEnvironment(runEnvironmentDeps, environmentInput);
    const decision = await resolveRunPlacement({
      orgId: request.orgId,
      runId: request.runId ?? randomUUID(),
      threadProfileId: thread.runProfileId,
      agentProfileId: agent.executionProfileId,
      issueRuleProfileId: request.issueRuleProfileId,
      agentSandboxPolicy: optionalSandboxPolicy(agent.config[AGENT_SANDBOX_POLICY_CONFIG_KEY]),
      environment: preContainer,
      profiles: this.profiles,
      hub: this.hub,
      claims: this.claims,
      worktrees: this.worktrees,
      materializations: this.materializations,
      sources: this.sources,
    });
    const resolved = await resolveRunEnvironment(runEnvironmentDeps, environmentInput);
    if (decision.request.isolation?.mode === 'container' && resolved.anchor === null) {
      throw new ThreadValidationException('container isolation requires a workspace anchor');
    }
    return {
      decision,
      environment: decision.request.isolation
        ? { ...resolved, isolation: decision.request.isolation }
        : resolved,
    };
  }
}
