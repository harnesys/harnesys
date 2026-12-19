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
  abstract findById(orgId: string, id: string): Promise<IssueScriptRun | undefined>;
  abstract listByIssue(orgId: string, issueId: string, limit?: number): Promise<IssueScriptRun[]>;
  abstract listActive(orgId: string, issueId: string): Promise<IssueScriptRun[]>;
  /** Marks runs left running by a previous process as failed. Returns how many changed. */
  abstract interruptRunning(orgId: string, now: string, summary: string): Promise<number>;
}
