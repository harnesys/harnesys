import type { IssueFireOutcome, IssueFireReason } from './issue.ts';

export interface IssueFireRequest {
  orgId: string;
  issueId: string;
  agentId: string;
  statusKey: string;
  reason: IssueFireReason;
  ruleId?: string | null;
  matchedLabelId: string | null;
  ownerUserId?: string | null;
  correlationId?: string;
  issueRuleProfileId?: string | null;
  sourceId?: string;
  workspaceSubpath?: string;
  worktreeId?: string;
  branch?: string;
}

export type IssueFireResult =
  | { outcome: 'fired'; runId: string }
  | { outcome: 'queued'; runId: string; reason: string }
  | { outcome: Exclude<IssueFireOutcome, 'fired' | 'queued'>; error?: string };

export abstract class IssueFirePort {
  abstract fire(request: IssueFireRequest): Promise<IssueFireResult>;
  abstract cancelRun(orgId: string, runId: string, reason: string): Promise<void>;
}

export type { IssueFireOutcome };
