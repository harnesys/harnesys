import type { IssueAssignmentInput } from '../../domain/issue/issue.ts';
import type { IssueAssignmentRecord } from '../../domain/issue/issue-assignment.ts';
import { FixtureAssignments, SnapshotTransactions } from './assignment-persist.fakes.ts';
import type { MemoryIssues } from './create-issue.use-case.fakes.ts';
import type { MemoryIssueExecutions } from './dispatch-issue-execution.fakes.ts';

export class RejectingAssignments extends FixtureAssignments {
  rejectNextWrite = false;

  override async write(input: IssueAssignmentInput): Promise<IssueAssignmentRecord> {
    if (this.rejectNextWrite) {
      this.rejectNextWrite = false;
      throw new Error('assignment rejected');
    }
    return await super.write(input);
  }
}

export class IssueAndExecutionTransactions extends SnapshotTransactions {
  constructor(
    issues: MemoryIssues,
    private readonly executions: MemoryIssueExecutions,
  ) {
    super(issues);
  }

  override async runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    const executions = new Map([...this.executions.rows].map(([id, row]) => [id, { ...row }]));
    try {
      return await super.runInTransaction(orgId, work);
    } catch (error) {
      this.executions.rows.clear();
      for (const [id, row] of executions) {
        this.executions.rows.set(id, row);
      }
      throw error;
    }
  }
}
