import type { IssueRunStopReason } from './issue-run-stop-reason.ts';

export interface StopIssueRunInput {
  orgId: string;
  issueId: string;
  reason: IssueRunStopReason;
  comment?: boolean;
}

export abstract class IssueRunControlPort {
  abstract stopActiveRun(input: StopIssueRunInput): Promise<boolean>;
}
