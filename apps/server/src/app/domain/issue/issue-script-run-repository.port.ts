import type {
  IssueScriptRun,
  IssueScriptRunInsert,
  IssueScriptRunSettle,
} from './issue-script-run.ts';

export abstract class IssueScriptRunRepositoryPort {
  abstract insert(rec: IssueScriptRunInsert): Promise<IssueScriptRun>;
  abstract settle(
    orgId: string,
    id: string,
    patch: IssueScriptRunSettle,
  ): Promise<IssueScriptRun | undefined>;
  abstract setMatchedRule(
    orgId: string,
    id: string,
    ruleId: string | null,
    updatedAt: string,
  ): Promise<void>;
  /** Marks a settled run as handled so recovery does not replay its branches. */
  abstract markHandled(orgId: string, id: string, updatedAt: string): Promise<void>;
  abstract findById(orgId: string, id: string): Promise<IssueScriptRun | undefined>;
  abstract listByIssue(orgId: string, issueId: string, limit?: number): Promise<IssueScriptRun[]>;
  abstract listActive(orgId: string, issueId: string): Promise<IssueScriptRun[]>;
  abstract listRunning(orgId: string): Promise<IssueScriptRun[]>;
  abstract listUnhandled(orgId: string, limit?: number): Promise<IssueScriptRun[]>;
  abstract latestGate(
    orgId: string,
    issueId: string,
    since: string,
    statusKey?: string,
    step?: string,
  ): Promise<IssueScriptRun | undefined>;
}
