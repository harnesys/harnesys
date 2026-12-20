import { Injectable, Logger } from '@harnesys/brix';
import type { UpdateIssueStatusBody, UpdateIssueStatusResponse } from '@harnesys/contracts';
import { SignalWakePort } from 'harnesys';
import { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import { isIssueSelfHandoff } from '../../domain/issue/issue-execution.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { applyLabelMutations, resolveFire } from '../../domain/issue/resolve-fire.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { applyResolvedFire } from './apply-resolved-fire.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import { AssignmentService } from './assignment.service.ts';
import { assignmentTargetFromInput } from './assignment-input.ts';
import { autoCreateIssueWorktree } from './auto-create-issue-worktree.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { scheduleResolvedScripts } from './board-script-schedule.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { scheduleResolvedWorkflows } from './board-workflow-schedule.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { fireSuppressionForBlockers, openBlockerRefs } from './issue-fire-blockers.ts';
import { loadActiveIssueAndBoard } from './issue-guards.ts';
import { IssuePublicService } from './issue-public.service.ts';
import {
  engineAttempts,
  engineRefs,
  issueStatusChangeKind,
  ruleTraceOf,
  toEngineIssue,
  warnResolvedOutcome,
} from './issue-rule-support.ts';
import { resolveExplicitAssignment } from './issue-status-assignment.ts';
import { assertStatusOnBoard } from './issue-status-guards.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';
import { stopIssueRunOnClose } from './stop-issue-run-on-close.ts';

export interface UpdateIssueStatusRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  actorAgentId?: string | null;
  body: UpdateIssueStatusBody;
}

@Injectable()
export class UpdateIssueStatusUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly fire: IssueFirePort,
    private readonly events: IssueEventsPort,
    private readonly wake: SignalWakePort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly assignments: AssignmentService,
    private readonly transactions: OrgTransactionPort,
    private readonly actorDirectory: ActorDirectoryPort,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly ruleNotifier: RuleNotifier,
    private readonly runControl: IssueRunControlPort,
    private readonly journal: IssueExecutionJournalPort,
    logger: Logger,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('update-issue-status');
  }

  async execute(request: UpdateIssueStatusRequest): Promise<UpdateIssueStatusResponse> {
    const { orgId, body } = request;
    const { issue, board } = await loadActiveIssueAndBoard(
      this.issues,
      this.boards,
      orgId,
      request.issueId,
    );
    assertStatusOnBoard(board, body.statusKey);
    const active = await this.executions.findActiveByIssue(orgId, issue.id);
    const explicitTarget = await assignmentTargetFromInput(body, this.actorDirectory, orgId);
    const explicit = await resolveExplicitAssignment({
      assignments: this.assignments,
      orgId,
      issue,
      target: explicitTarget,
    });
    const byActorId = await this.actingActors.resolve({
      orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    const blockers = await openBlockerRefs({
      orgId,
      issueId: issue.id,
      ports: { issues: this.issues, dependencies: this.dependencies, boards: this.boards },
    });
    const attempts = await engineAttempts({
      journal: this.journal,
      orgId,
      issue,
      statusKey: body.statusKey,
    });
    const resolved = resolveFire({
      rules: board.rules,
      event: { type: 'status_entered', statusKey: body.statusKey },
      issue: toEngineIssue(issue, blockers.length > 0, attempts),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: explicit,
      hasOpenBlockers: blockers.length > 0,
    });
    warnResolvedOutcome(this.log, orgId, board.id, resolved);
    const now = new Date().toISOString();
    const handoffPending = isIssueSelfHandoff({
      execution: active,
      actorAgentId: request.actorAgentId,
      targetStatusKey: resolved.finalStatusKey,
    });
    await autoCreateIssueWorktree(
      {
        sources: this.sources,
        worktrees: this.worktrees,
        materializations: this.materializations,
        machineConfig: this.machineConfig,
        createIssueWorktree: this.createIssueWorktree,
        events: this.events,
        logger: this.log,
      },
      orgId,
      issue,
      resolved.finalStatusKey,
    );
    const finalIssue = await applyResolvedFire(
      {
        issues: this.issues,
        boards: this.boards,
        assignments: this.assignments,
        transactions: this.transactions,
        labels: this.labels,
        dependencies: this.dependencies,
        agents: this.agents,
        profiles: this.profiles,
        executions: this.executions,
        fire: this.fire,
        events: this.events,
        sources: this.sources,
        materializations: this.materializations,
        worktrees: this.worktrees,
        machineConfig: this.machineConfig,
        driver: this.driver,
        createIssueWorktree: this.createIssueWorktree,
        log: this.log,
        ...(this.contentProxy ? { contentProxy: this.contentProxy } : {}),
        ...(this.scripts === undefined ? {} : { scripts: this.scripts }),
        ...(this.workflows === undefined ? {} : { workflows: this.workflows }),
      },
      {
        orgId,
        issue,
        board,
        explicitTarget,
        resolved,
        labelIds: applyLabelMutations(issue.labels, resolved),
        now,
        actorAgentId: request.actorAgentId ?? null,
        byActorId,
        handoffExecutionId: handoffPending && active !== null ? active.id : null,
      },
    );
    await stopIssueRunOnClose({
      orgId,
      issue,
      previousBoard: board,
      nextBoard: board,
      nextStatusKey: resolved.finalStatusKey,
      actorAgentId: request.actorAgentId ?? null,
      byActorId,
      deps: {
        executions: this.executions,
        runControl: this.runControl,
        actorDirectory: this.actorDirectory,
      },
    });
    await applyResolvedWakes({ wake: this.wake }, orgId, issue.id, resolved);
    if (finalIssue.statusKey !== issue.statusKey) {
      await this.scripts?.cancelForIssue(orgId, issue.id, {
        phase: 'gate',
        reason: `card moved from ${issue.statusKey} to ${finalIssue.statusKey}`,
        discard: true,
      });
      await this.workflows?.cancelForIssue(orgId, issue.id, {
        phase: 'gate',
        reason: `card moved from ${issue.statusKey} to ${finalIssue.statusKey}`,
        discard: true,
      });
    }
    this.events.emit(orgId, {
      type: 'issue',
      issue: finalIssue,
      change: issueStatusChangeKind(board, issue.statusKey, finalIssue.statusKey),
    });
    for (const notification of resolved.notifications) {
      this.events.emit(orgId, {
        type: 'rule-notification',
        boardId: board.id,
        issueId: issue.id,
        text: notification.text,
      });
    }
    if (resolved.notifications.length > 0) {
      await this.ruleNotifier.deliver(orgId, finalIssue, board, resolved.notifications);
    }
    await scheduleResolvedScripts({
      scripts: this.scripts,
      orgId,
      issue: finalIssue,
      board,
      resolved,
      log: this.log,
    });
    await scheduleResolvedWorkflows({
      workflows: this.workflows,
      orgId,
      issue: finalIssue,
      board,
      resolved,
      log: this.log,
    });
    const suppressed = fireSuppressionForBlockers({ blockers, resolved, board });
    const result = await this.publics.one(orgId, finalIssue);
    return {
      ...result,
      ruleTrace: ruleTraceOf(resolved),
      ...(suppressed === null ? {} : { fireSuppressed: suppressed }),
    };
  }
}
