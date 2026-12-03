import { Injectable } from '@harnesys/brix';
import type { ActorRef, PreviewBoardRulesResponse } from '@harnesys/contracts';
import { toActorRef } from '../../domain/actor/actor.ts';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import {
  IssueBoardNotFoundException,
  IssueNotFoundException,
} from '../../domain/issue/issue.error.ts';
import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { runRules } from '../../domain/issue/rule-engine.ts';
import { type RuleDirectorySnapshot } from '../../domain/issue/rule-targets.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';

export interface PreviewBoardRulesRequest {
  orgId: string;
  boardId: string;
  issueId: string;
}

@Injectable()
export class PreviewBoardRulesUseCase {
  constructor(
    private readonly boards: IssueBoardRepositoryPort,
    private readonly issues: IssueRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly ruleDirectory: RuleDirectoryService,
  ) {}

  async execute(request: PreviewBoardRulesRequest): Promise<PreviewBoardRulesResponse> {
    const { orgId } = request;
    const board = await this.boards.findById(orgId, request.boardId);
    if (!board) {
      throw new IssueBoardNotFoundException(request.boardId);
    }
    const issue = await this.issues.findById(orgId, request.issueId);
    if (!issue || issue.boardId !== board.id) {
      throw new IssueNotFoundException(request.issueId);
    }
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
    const snapshot = await this.ruleDirectory.snapshot(orgId);
    const outcome = runRules({
      rules: board.rules,
      event: { type: 'status_entered', statusKey: issue.statusKey },
      issue: toEngineIssue(issue, openBlockers),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot,
        orgId,
      }),
    });
    const assign = outcome.assigns[0] ?? null;
    const assignee = assign === null ? null : actorRefOf(snapshot, assign.actorId);
    return {
      preview: {
        assignee,
        executionProfileId: assign?.executionProfileId ?? null,
        ruleId: assign?.ruleId ?? null,
        finalStatusKey: outcome.finalStatusKey,
        addLabelIds: outcome.addLabelIds,
        removeLabelIds: outcome.removeLabelIds,
        unassign: outcome.unassign,
        notifications: outcome.notifications.map((notification) => ({
          targets: notification.targetActorIds
            .map((actorId) => actorRefOf(snapshot, actorId))
            .filter((actor): actor is ActorRef => actor !== null),
          text: notification.text,
        })),
        matchedRuleIds: outcome.matchedRuleIds,
        skippedRules: outcome.skippedRules,
        stopped: outcome.stopped,
      },
    };
  }
}

function actorRefOf(snapshot: RuleDirectorySnapshot, actorId: string): ActorRef | null {
  const actor = snapshot.actors.find((row) => row.id === actorId);
  return actor === undefined ? null : toActorRef(actor);
}
