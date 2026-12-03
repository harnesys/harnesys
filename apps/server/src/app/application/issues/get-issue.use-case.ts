import { Injectable } from '@harnesys/brix';
import type {
  GetIssueResponse,
  IssueExecutionPublic,
  IssueLaunchPreview,
  IssuePlacementCandidate,
  IssuePlacementDiagnosis,
} from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { ExecutionProfilePort } from '../../domain/execution-profile/execution-profile.port.ts';
import { LOCAL_EXECUTION_PROFILE_ID } from '../../domain/execution-profile/execution-profile.ts';
import { PendingPlacementPort } from '../../domain/fleet/pending-placement.port.ts';
import type { IssueBoardRecord } from '../../domain/issue/board.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import { IssueNotFoundException } from '../../domain/issue/issue.error.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { IssueAttachmentRepositoryPort } from '../../domain/issue/issue-attachment-repository.port.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { pickAssignment } from '../../domain/issue/pick-assignment.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import { resolveEffectiveProfile } from '../execution-profile/resolve-effective-profile.ts';
import { toPublicWorktree } from '../source/to-public-worktree.ts';
import {
  toAttachmentPublic,
  toCommentPublic,
  toDependencyPublic,
  toRulePublic,
} from './issue-mappers.ts';
import { IssuePublicService } from './issue-public.service.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface GetIssueRequest {
  orgId: string;
  issueId: string;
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
  ) {}

  async execute(request: GetIssueRequest): Promise<GetIssueResponse> {
    const { orgId, issueId } = request;
    const issue = await this.issues.findById(orgId, issueId);
    if (!issue) {
      throw new IssueNotFoundException(issueId);
    }
    const board = await this.boards.findById(orgId, issue.boardId);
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
    return {
      issue: await this.publics.one(orgId, issue),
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
      placement: await this.placementDiagnosis(orgId, execution),
      launchPreview:
        board !== undefined
          ? await this.launchPreview({
              orgId,
              board,
              issue,
            })
          : { agentId: null, ruleId: null, profileId: null, profileSource: null },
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

  private async placementDiagnosis(
    orgId: string,
    execution: IssueExecution | null,
  ): Promise<IssuePlacementDiagnosis | null> {
    if (!execution?.runId) {
      return null;
    }
    const pending = await this.pending.findByRun(orgId, execution.runId);
    if (!pending) {
      return {
        summary:
          execution.state === 'active' ? 'Run placed and active' : `Execution ${execution.state}`,
        profileId: execution.profileId,
        profileSource: null,
        selectedNodeId: null,
        unavailableReason: null,
        waiting: false,
        candidates: [],
      };
    }
    let candidates: IssuePlacementCandidate[] = [];
    try {
      const parsed = JSON.parse(pending.lastCandidatesJson) as IssuePlacementCandidate[];
      if (Array.isArray(parsed)) {
        candidates = parsed.map((item) => ({
          nodeId: String(item.nodeId),
          eligible: Boolean(item.eligible),
          reasons: Array.isArray(item.reasons) ? item.reasons.map(String) : [],
          activeClaims: typeof item.activeClaims === 'number' ? item.activeClaims : 0,
        }));
      }
    } catch {
      candidates = [];
    }
    return {
      summary: pending.lastReason,
      profileId: pending.profileId,
      profileSource: null,
      selectedNodeId: null,
      unavailableReason: pending.lastReason,
      waiting: true,
      candidates,
    };
  }

  private async launchPreview(input: {
    orgId: string;
    board: IssueBoardRecord;
    issue: IssueRecord;
  }): Promise<IssueLaunchPreview> {
    const { orgId, board, issue } = input;
    const isClosed = issueClosedChecker({
      orgId,
      issues: this.issues,
      boards: this.boards,
    });
    const openBlockers = await hasOpenBlockersAsync(
      await this.dependencies.listAll(orgId),
      issue.id,
      isClosed,
    );
    const picked =
      issue.assignee?.kind === 'user'
        ? null
        : pickAssignment({
            rules: board.rules,
            issue: toEngineIssue(issue, openBlockers),
            refs: await engineRefs({
              board,
              labels: this.labels,
              snapshot: await this.ruleDirectory.snapshot(orgId),
              orgId,
            }),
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
