import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import { SignalWakePort } from 'harnesys';
import { IssueBoardRepositoryPort } from '../../domain/issue/board-repository.port.ts';

import { IssueDependencyRepositoryPort } from '../../domain/issue/issue-dependency-repository.port.ts';
import type { IssueDomainEvent } from '../../domain/issue/issue-events.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { IssueLabelRepositoryPort } from '../../domain/issue/label-repository.port.ts';
import { applyLabelMutations, resolveFire } from '../../domain/issue/resolve-fire.ts';
import { applyResolvedWakes } from './apply-resolved-wakes.ts';
import { AssignmentService } from './assignment.service.ts';
import {
  engineRefs,
  hasOpenBlockersAsync,
  issueClosedChecker,
  toEngineIssue,
} from './issue-rule-support.ts';
import { persistRuleOutcome } from './persist-rule-outcome.ts';
import { RuleDirectoryService } from './rule-directory.service.ts';
import { RuleNotifier } from './rule-notifier.ts';

type IssueExecutionSettledEvent = Extract<IssueDomainEvent, { type: 'issue-execution-settled' }>;

@Injectable()
export class RunSettledRulesUseCase implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private unsubscribe: (() => void) | null = null;

  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly boards: IssueBoardRepositoryPort,
    private readonly dependencies: IssueDependencyRepositoryPort,
    private readonly labels: IssueLabelRepositoryPort,
    private readonly events: IssueEventsPort,
    private readonly wake: SignalWakePort,
    private readonly assignments: AssignmentService,
    private readonly ruleDirectory: RuleDirectoryService,
    private readonly ruleNotifier: RuleNotifier,
    logger: Logger,
  ) {
    this.log = logger.child('run-settled-rules');
  }

  onModuleInit(): void {
    this.unsubscribe = this.events.subscribe((orgId, event) => {
      if (event.type !== 'issue-execution-settled') {
        return;
      }
      void this.handle(orgId, event).catch((error) => {
        this.log.warn({ error, orgId, issueId: event.issueId }, 'run_settled rules failed');
      });
    });
  }

  onModuleDestroy(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  private async handle(orgId: string, event: IssueExecutionSettledEvent): Promise<void> {
    const issue = await this.issues.findById(orgId, event.issueId);
    if (!issue) {
      return;
    }
    const board = await this.boards.findById(orgId, issue.boardId);
    if (!board) {
      return;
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
    const resolved = resolveFire({
      rules: board.rules,
      event: { type: 'run_settled' },
      issue: toEngineIssue(issue, openBlockers),
      refs: await engineRefs({
        board,
        labels: this.labels,
        snapshot: await this.ruleDirectory.snapshot(orgId),
        orgId,
      }),
      explicitAssignee: null,
      hasOpenBlockers: openBlockers,
    });
    if (resolved.matchedRuleIds.length === 0) {
      return;
    }
    const assignment =
      resolved.assignment === null
        ? undefined
        : { target: resolved.assignment.target, actorId: resolved.assignment.actorId };
    const finalIssue = await persistRuleOutcome(
      { issues: this.issues, boards: this.boards, assignments: this.assignments },
      {
        orgId,
        issue,
        finalStatusKey: resolved.finalStatusKey,
        ...(assignment === undefined ? {} : { assignment }),
        labelIds: applyLabelMutations(issue.labels, resolved),
        unassign: resolved.unassign,
        byActorId: null,
        reason: 'rule',
      },
    );
    this.events.emit(orgId, { type: 'issue', issue: finalIssue });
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
    await applyResolvedWakes({ wake: this.wake }, orgId, issue.id, resolved);
  }
}
