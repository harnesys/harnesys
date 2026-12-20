import { Injectable, Logger } from '@harnesys/brix';
import type { IssueNudgeResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { FleetContentProxyPort } from '../../domain/fleet/fleet-content-proxy.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';
import {
  IssueArchivedException,
  IssueAssignedToHumanException,
  IssueBoardArchivedException,
  IssueBoardNotFoundException,
  IssueExecutionActiveException,
  IssueHandoffBlockedException,
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueFirePort } from '../../domain/issue/issue-fire.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { type PickedAssignment, pickAssignment } from '../../domain/issue/pick-assignment.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { SourceDriverPort } from '../../domain/source/source-driver.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { AssignmentService } from './assignment.service.ts';
import { scriptGateBlockReason } from './board-script-gate-rules.ts';
import { BoardScriptRunService } from './board-script-run.service.ts';
import { isGateBlockReason, workflowGateBlockReason } from './board-workflow-gate-rules.ts';
import { BoardWorkflowRunService } from './board-workflow-run.service.ts';
import { CreateIssueWorktreeUseCase } from './create-issue-worktree.use-case.ts';
import { dispatchIssueExecution } from './dispatch-issue-execution.ts';
import { IssuePublicService } from './issue-public.service.ts';
import { engineAttempts, engineRefs, toEngineIssue } from './issue-rule-support.ts';
import { mapNudgeSignal, type NudgeOutcome } from './nudge-issue.outcome.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

interface NudgeTarget {
  agentId: string;
  assigned: PickedAssignment | null;
}

interface NudgePreparation {
  target: NudgeTarget;
  issue: IssueRecord;
}

export interface NudgeIssueRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  actorAgentId?: string | null;
}

@Injectable()
export class NudgeIssueUseCase {
  private readonly log: Logger;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly executions: IssueExecutionPort,
    private readonly journal: IssueExecutionJournalPort,
    private readonly fire: IssueFirePort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machineConfig: MachineConfigPort,
    private readonly driver: SourceDriverPort,
    private readonly contentProxy: FleetContentProxyPort,
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly events: IssueEventsPort,
    private readonly assignments: AssignmentService,
    private readonly actingActors: CollaborationActorResolver,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly createIssueWorktree: CreateIssueWorktreeUseCase,
    logger: Logger,
    private readonly scripts?: BoardScriptRunService,
    private readonly workflows?: BoardWorkflowRunService,
  ) {
    this.log = logger.child('nudge-issue');
  }

  async execute(request: NudgeIssueRequest): Promise<IssueNudgeResponse> {
    const { orgId } = request;
    const issue = await this.loadIssue(orgId, request.issueId);
    const board = await this.loadBoard(orgId, issue);
    this.assertStarted(board, issue);
    this.assertNotHumanAssigned(issue);
    const active = await this.executions.findActiveByIssue(orgId, issue.id);
    if (active) {
      return await this.response(
        orgId,
        issue,
        mapNudgeSignal({ kind: 'active', state: active.state, runId: active.runId }, null),
      );
    }
    const gateReason =
      (await scriptGateBlockReason(this.scripts, orgId, issue, {
        allowSettledFailure: true,
      })) ??
      (await workflowGateBlockReason(this.workflows, orgId, issue, {
        allowSettledFailure: true,
      }));
    if (gateReason !== null) {
      const blocked = await this.withBlockedReason(orgId, issue, gateReason);
      return await this.response(
        orgId,
        blocked,
        mapNudgeSignal({ kind: 'guard-blocked', reason: gateReason }, null),
      );
    }
    const attempts = await engineAttempts({ journal: this.journal, orgId, issue });
    if (this.blockedByGuard(issue)) {
      return await this.response(
        orgId,
        issue,
        mapNudgeSignal({ kind: 'guard-blocked', reason: this.guardBlockedMessage(issue) }, null),
      );
    }
    const prepared = await this.assignTarget(orgId, board, issue, request, attempts);
    return await this.dispatch(request, board, prepared);
  }

  private async assignTarget(
    orgId: string,
    board: IssueBoardRecord,
    issue: IssueRecord,
    request: NudgeIssueRequest,
    attempts: IssueAttemptsSnapshot,
  ): Promise<NudgePreparation> {
    const target = await this.resolveTarget(orgId, board, issue, attempts);
    const byActorId = await this.actingActors.resolve({
      orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(request.actorAgentId === undefined ? {} : { agentId: request.actorAgentId }),
    });
    const assigned = await this.assignments.assignAgent({
      orgId,
      issueId: issue.id,
      agentId: target.agentId,
      byActorId,
      reason: 'manual',
      note: 'nudge',
    });
    const current = assigned.changed
      ? assigned.issue
      : ((await this.issues.findById(orgId, issue.id)) ?? issue);
    return { target, issue: current };
  }

  private async dispatch(
    request: NudgeIssueRequest,
    board: IssueBoardRecord,
    prepared: NudgePreparation,
  ): Promise<IssueNudgeResponse> {
    const { orgId } = request;
    const { target, issue } = prepared;
    const issueRuleProfileId = target.assigned?.executionProfileId ?? null;
    const agent = await this.agents.findById(orgId, target.agentId);
    const effective = resolveEffectiveProfile({
      issueRuleProfileId,
      agentProfileId: agent?.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    const cleared =
      issue.blockedReason === null
        ? issue
        : await this.issues.update(orgId, issue.id, {
            blockedReason: null,
            retryAt: null,
            updatedAt: new Date().toISOString(),
          });
    try {
      const result = await dispatchIssueExecution({
        orgId,
        issue: cleared,
        board,
        statusKey: cleared.statusKey,
        agentId: target.agentId,
        reason: 'override',
        matchedLabelId: null,
        ownerUserId: target.assigned?.createdByUserId ?? null,
        ruleId: target.assigned?.ruleId ?? null,
        issueRuleProfileId,
        profileId: effective.profileId,
        journal: this.journal,
        scripts: this.scripts,
        workflows: this.workflows,
        executions: this.executions,
        fire: this.fire,
        issues: this.issues,
        sources: this.sources,
        materializations: this.materializations,
        events: this.events,
        worktrees: this.worktrees,
        machineConfig: this.machineConfig,
        driver: this.driver,
        createIssueWorktree: this.createIssueWorktree,
        logger: this.log,
        contentProxy: this.contentProxy,
      });
      if (
        result.kind === 'blocked' &&
        (result.blockedBy === 'script' || result.blockedBy === 'workflow')
      ) {
        await this.withBlockedReason(orgId, issue, result.notification);
      }
      const current = (await this.issues.findById(orgId, issue.id)) ?? issue;
      return await this.response(
        orgId,
        current,
        mapNudgeSignal({ kind: 'dispatch', result }, current.retryAt),
      );
    } catch (error) {
      const current = (await this.issues.findById(orgId, issue.id)) ?? issue;
      const outcome = this.dispatchFailure(error);
      if (outcome === null) {
        throw error;
      }
      return await this.response(orgId, current, outcome);
    }
  }

  private dispatchFailure(error: unknown): NudgeOutcome | null {
    if (error instanceof IssueExecutionActiveException) {
      return mapNudgeSignal({ kind: 'race-active' }, null);
    }
    if (error instanceof IssueHandoffBlockedException) {
      return mapNudgeSignal({ kind: 'handoff-blocked', reason: error.message }, null);
    }
    return null;
  }

  private async response(
    orgId: string,
    issue: IssueRecord,
    outcome: NudgeOutcome,
  ): Promise<IssueNudgeResponse> {
    const current = (await this.issues.findById(orgId, issue.id)) ?? issue;
    return { issue: await this.publics.one(orgId, current), ...outcome };
  }

  private assertNotHumanAssigned(issue: IssueRecord): void {
    if (issue.assignee?.kind === 'user') {
      throw new IssueAssignedToHumanException(issue.id);
    }
  }

  private async loadIssue(orgId: string, issueId: string): Promise<IssueRecord> {
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      throw new IssueNotFoundException(issueId);
    }
    return issue;
  }

  private async loadBoard(orgId: string, issue: IssueRecord): Promise<IssueBoardRecord> {
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(issue.boardId);
    }
    if (board.status === 'archived') {
      throw new IssueBoardArchivedException(board.id);
    }
    if (issue.archivedAt !== null) {
      throw new IssueArchivedException(issue.id);
    }
    return board;
  }

  private assertStarted(board: IssueBoardRecord, issue: IssueRecord): void {
    const status = board.statuses.find((row) => row.key === issue.statusKey);
    if (status?.category !== 'started') {
      throw new IssueValidationException(`cannot nudge issue in status: ${issue.statusKey}`);
    }
  }

  private async withBlockedReason(
    orgId: string,
    issue: IssueRecord,
    reason: string,
  ): Promise<IssueRecord> {
    if (issue.blockedReason === reason && issue.retryAt === null) {
      return issue;
    }
    const updated = await this.issues.update(orgId, issue.id, {
      blockedReason: reason,
      retryAt: null,
      updatedAt: new Date().toISOString(),
    });
    this.events.emit(orgId, { type: 'issue', issue: updated });
    return updated;
  }

  private guardBlockedMessage(issue: IssueRecord): string {
    return `issue is blocked by a rule guard: ${issue.blockedReason}; satisfy the guard or use issue_redispatch to force a run`;
  }

  private blockedByGuard(issue: IssueRecord): boolean {
    if (issue.blockedReason === null) {
      return false;
    }
    if (isGateBlockReason(issue.blockedReason)) {
      return false;
    }
    const last = issue.fireTrail.at(-1);
    const capped = last?.reasonCode === 'cap-reached' && last.error === issue.blockedReason;
    return !capped;
  }

  private async resolveTarget(
    orgId: string,
    board: IssueBoardRecord,
    issue: IssueRecord,
    attempts: IssueAttemptsSnapshot,
  ): Promise<NudgeTarget> {
    if (issue.assigneeAgentId !== null) {
      return { agentId: issue.assigneeAgentId, assigned: null };
    }
    const assigned = pickAssignment({
      rules: board.rules,
      issue: toEngineIssue(issue, false, attempts),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
    });
    const agentId = assigned?.actorKind === 'agent' ? assigned.agentId : null;
    if (agentId === null) {
      throw new IssueValidationException('no assignee or rule to resolve nudge target');
    }
    return { agentId, assigned };
  }
}
