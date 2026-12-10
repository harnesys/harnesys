import { z } from 'zod';
import type { IssueBoardRecord } from './board.ts';
import type { IssueRecord } from './issue.ts';
import type { IssueLabelRecord } from './label.ts';

export const IssueChangeKindSchema = z.enum([
  'created',
  'status',
  'closed',
  'reopened',
  'comment',
  'assignment',
  'updated',
]);

export type IssueChangeKind = z.infer<typeof IssueChangeKindSchema>;

export const IssueRunOutcomeKindSchema = z.enum([
  'completed',
  'failed',
  'cancelled',
  'budget-exhausted',
]);

export type IssueRunOutcomeKind = z.infer<typeof IssueRunOutcomeKindSchema>;

export interface IssueCommentEvent {
  id: string;
  text: string;
  authorAgentId?: string;
}

export type IssueDomainEvent =
  | { type: 'issue'; issue: IssueRecord; change?: IssueChangeKind; comment?: IssueCommentEvent }
  | { type: 'issue-deleted'; issueId: string; boardId: string }
  | { type: 'board'; board: IssueBoardRecord }
  | { type: 'board-deleted'; boardId: string }
  | { type: 'rule-notification'; boardId: string; issueId: string; text: string }
  | { type: 'label'; label: IssueLabelRecord }
  | { type: 'label-deleted'; labelId: string }
  | {
      type: 'issue-execution-settled';
      issueId: string;
      runId: string;
      agentId: string;
      outcome: IssueRunOutcomeKind;
      stopReason?: string | null;
      message?: string;
      code?: string;
      startedAt: string;
      settledAt: string;
      fromCancellation?: boolean;
      budgetExhaustion?: IssueBudgetExhaustion;
    };

export interface IssueBudgetExhaustion {
  message: string;
}

export type IssueDomainEventListener = (orgId: string, event: IssueDomainEvent) => void;

export abstract class IssueEventsPort {
  abstract subscribe(listener: IssueDomainEventListener): () => void;
  abstract emit(orgId: string, event: IssueDomainEvent): void;
}
