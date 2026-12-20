import { Injectable } from '@harnesys/brix';
import type {
  GetIssueResponse,
  IssueExecutionPublic,
  IssueLaunchPreview,
  IssueNext,
  IssuePublic,
  IssueReason,
} from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import {
  EscalationEventRepositoryPort,
  EscalationPolicyRepositoryPort,
} from '../../domain/escalation/escalation.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueDependencyRecord, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { IssueAttemptsSnapshot } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueExecutionJournalPort } from '../../domain/issue/issue-execution-journal.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueScriptRunRepositoryPort } from '../../domain/issue/issue-script-run-repository.port.ts';
import { IssueWorkflowRunRepositoryPort } from '../../domain/issue/issue-workflow-run-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { pickAssignment } from '../../domain/issue/pick-assignment.ts';
import type { EngineRefs } from '../../domain/issue/rule-engine.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { issueEscalationWatch } from '../escalation/escalation-issue-context.watch.ts';
import { toEscalationEventPublic } from '../escalation/escalation-mappers.ts';
import { issueEscalationAnchorAt } from '../escalation/issue-escalation-anchor.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { toPublicWorktree } from '../source/to-public-worktree.ts';
import {
  issueReliabilityFields,
  toAttachmentPublic,
  toCommentPublic,
  toDependencyPublic,
  toRulePublic,
  toScriptRunPublic,
  toWorkflowRunPublic,
} from './issue-mappers.ts';
import { buildIssueProjections } from './issue-next.ts';
import { issuePlacementDiagnosis } from './issue-placement-diagnosis.ts';
import { IssuePublicService } from './issue-public.service.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { assertStatusOnBoard } from './issue-status-guards.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface GetIssueRequest {
  orgId: string;
  issueId: string;
  statusKey?: string;
}

@Injectable()
export class GetIssueUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly profiles: ExecutionProfilePort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly attachments: IssueAttachmentRepositoryPort,
    private readonly executions: IssueExecutionPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly pending: PendingPlacementPort,
    private readonly publics: IssuePublicService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly journal: IssueExecutionJournalPort,
    private readonly escalationPolicies: EscalationPolicyRepositoryPort,
    private readonly escalationEvents: EscalationEventRepositoryPort,
    private readonly departments: DepartmentRegistryPort,
    private readonly memberships: DepartmentMembershipPort,
    private readonly scriptRuns?: IssueScriptRunRepositoryPort,
    private readonly workflowRuns?: IssueWorkflowRunRepositoryPort,
  ) {}

  async execute(request: GetIssueRequest): Promise<GetIssueResponse> {
    const { orgId, issueId } = request;
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      throw new IssueNotFoundException(issueId);
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (request.statusKey !== undefined && board !== undefined) {
      assertStatusOnBoard(board, request.statusKey);
    }
    const execution = await this.executions.findActiveByIssue(orgId, issueId);
    const worktreeRow =
      (await this.pickWorktree(orgId, issueId, execution?.worktreeId ?? null)) ??
      (await this.worktrees.listForIssue(orgId, issueId)).find((row) => row.state !== 'removing') ??
      null;
    const [comments, subtasks, dependencies, dependents, attachments] = await Promise.all([
      this.comments.listByIssue(orgId, issueId),
      this.issues.listChildren(orgId, issueId),
      this.dependencies.listByIssue(orgId, issueId),
      this.dependencies.listDependents(orgId, issueId),
      this.attachments.listByIssue(orgId, issueId),
    ]);
    const directorySnapshot = await this.ruleDirectory.snapshot(orgId);
    const { isDependencyClosed, openBlockers } = await this.dependencyClosure(
      orgId,
      issue,
      dependencies,
    );
    const escalationAnchorAt = await issueEscalationAnchorAt({
      orgId,
      issue,
      dependencies,
      issues: this.issues,
    });
    const refs =
      board === undefined
        ? null
        : await engineRefs({ board, labels: this.labels, snapshot: directorySnapshot, orgId });
    const [attemptsSnapshot, lastSettled, issuePublic, escalation, escalationEvents] =
      await Promise.all([
        this.journal.getAttemptsSnapshot(orgId, issue.id, issue.statusKey, issue.assigneeAgentId),
        this.journal.findLatestSettled(orgId, issue.id),
        this.publics.one(orgId, issue),
        issueEscalationWatch(
          {
            policies: this.escalationPolicies,
            departments: this.departments,
            memberships: this.memberships,
            events: this.escalationEvents,
          },
          {
            orgId,
            issue,
            boardDepartmentId: board?.departmentId ?? null,
            openBlockers,
            anchorAt: escalationAnchorAt,
          },
        ),
        this.escalationEvents.listBySubject(orgId, 'issue', issue.id, 1),
      ]);
    const { reason, next } = await buildIssueProjections(
      {
        journal: this.journal,
        labels: this.labels,
        directory: { snapshot: async () => directorySnapshot },
      },
      {
        orgId,
        issue,
        board: board ?? null,
        activeExecution: execution,
        attempts: attemptsSnapshot,
        dependencies,
        lastSettled,
        isDependencyClosed,
        refs,
        openBlockers,
        escalation,
        statusEntryStatusKey: request.statusKey ?? null,
      },
    );
    return {
      issue: this.issueSection({
        issue,
        issuePublic,
        attemptsSnapshot,
        lastSettled,
        reason,
        next,
      }),
      comments: comments.map(toCommentPublic),
      subtasks: await this.publics.many(
        orgId,
        subtasks,
        board === undefined ? new Map() : new Map([[board.id, board]]),
      ),
      dependencies: dependencies.map(toDependencyPublic),
      dependents: dependents.map(toDependencyPublic),
      attachments: attachments.map(toAttachmentPublic),
      rules: board?.rules.map(toRulePublic) ?? [],
      execution: execution ? toExecutionPublic(execution) : null,
      worktree: worktreeRow ? toPublicWorktree(worktreeRow, null) : null,
      placement: await issuePlacementDiagnosis(orgId, execution, this.pending),
      escalation,
      lastEscalation:
        escalationEvents[0] === undefined ? null : toEscalationEventPublic(escalationEvents[0]),
      launchPreview: await this.launchPreviewSection({
        orgId,
        board,
        issue,
        refs,
        openBlockers,
        attempts: attemptsSnapshot,
      }),
      ...(this.scriptRuns === undefined
        ? {}
        : {
            scriptRuns: (await this.scriptRuns.listByIssue(orgId, issueId, 20)).map(
              toScriptRunPublic,
            ),
          }),
      ...(this.workflowRuns === undefined
        ? {}
        : {
            workflowRuns: (await this.workflowRuns.listByIssue(orgId, issueId, 20)).map(
              toWorkflowRunPublic,
            ),
          }),
    };
  }

  private issueSection(input: {
    issue: IssueRecord;
    issuePublic: IssuePublic;
    attemptsSnapshot: IssueAttemptsSnapshot;
    lastSettled: IssueExecution | null;
    reason: IssueReason | null;
    next: IssueNext;
  }): IssuePublic {
    return {
      ...input.issuePublic,
      ...issueReliabilityFields(input.issue, input.attemptsSnapshot, input.lastSettled),
      ...(input.reason === null ? {} : { reason: input.reason }),
      ...(Object.keys(input.next).length > 0 ? { next: input.next } : {}),
    };
  }

  private async launchPreviewSection(input: {
    orgId: string;
    board: IssueBoardRecord | undefined;
    issue: IssueRecord;
    refs: EngineRefs | null;
    openBlockers: boolean;
    attempts: IssueAttemptsSnapshot;
  }): Promise<IssueLaunchPreview> {
    const { board, refs } = input;
    if (board === undefined || refs === null) {
      return { agentId: null, ruleId: null, profileId: null, profileSource: null };
    }
    return await this.launchPreview({
      orgId: input.orgId,
      board,
      issue: input.issue,
      refs,
      openBlockers: input.openBlockers,
      attempts: input.attempts,
    });
  }

  private async dependencyClosure(
    orgId: string,
    issue: IssueRecord,
    dependencies: IssueDependencyRecord[],
  ): Promise<{
    isDependencyClosed: (issueId: string) => Promise<boolean>;
    openBlockers: boolean;
  }> {
    const memo = new Map<string, boolean>();
    const isDependencyClosed = async (depIssueId: string): Promise<boolean> => {
      const known = memo.get(depIssueId);
      if (known !== undefined) {
        return known;
      }
      const closed = await issueClosedChecker({
        orgId,
        issues: this.issues,
        boards: this.boards,
      })(depIssueId);
      memo.set(depIssueId, closed);
      return closed;
    };
    return {
      isDependencyClosed,
      openBlockers: await hasOpenBlockersAsync(dependencies, issue.id, isDependencyClosed),
    };
  }

  private async pickWorktree(orgId: string, issueId: string, worktreeId: string | null) {
    if (worktreeId) {
      return await this.worktrees.findById(orgId, worktreeId);
    }
    return (
      (await this.worktrees.listForIssue(orgId, issueId)).find(
        (row) => row.state === 'ready' || row.state === 'creating',
      ) ?? null
    );
  }

  private async launchPreview(input: {
    orgId: string;
    board: IssueBoardRecord;
    issue: IssueRecord;
    refs: EngineRefs;
    openBlockers: boolean;
    attempts: IssueAttemptsSnapshot;
  }): Promise<IssueLaunchPreview> {
    const { orgId, board, issue, refs, openBlockers, attempts } = input;
    const picked =
      issue.assignee?.kind === 'user'
        ? null
        : pickAssignment({
            rules: board.rules,
            issue: toEngineIssue(issue, openBlockers, attempts),
            refs,
          });
    const agentPicked = picked?.actorKind === 'agent' ? picked : null;
    const ruleDriven =
      agentPicked !== null &&
      (issue.assigneeAgentId === null || agentPicked.agentId === issue.assigneeAgentId)
        ? agentPicked
        : null;
    const agentId = issue.assigneeAgentId ?? agentPicked?.agentId ?? null;
    const agent = agentId === null ? undefined : await this.agents.findById(orgId, agentId);
    const effective = resolveEffectiveProfile({
      issueRuleProfileId: ruleDriven?.executionProfileId ?? null,
      agentProfileId: agent?.executionProfileId ?? null,
      orgDefaultProfileId: (await this.profiles.getDefault(orgId)) ?? LOCAL_EXECUTION_PROFILE_ID,
    });
    return {
      agentId,
      ruleId: ruleDriven?.ruleId ?? null,
      profileId: effective.profileId,
      profileSource: effective.selectedBy,
    };
  }
}

function toExecutionPublic(execution: IssueExecution): IssueExecutionPublic {
  return {
    id: execution.id,
    issueId: execution.issueId,
    runId: execution.runId,
    agentId: execution.agentId,
    worktreeId: execution.worktreeId,
    state: execution.state,
    requestedStatus: execution.requestedStatus,
    ruleId: execution.ruleId,
    profileId: execution.profileId,
    correlationId: execution.correlationId,
    createdAt: execution.createdAt,
    updatedAt: execution.updatedAt,
  };
}
