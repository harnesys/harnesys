import { appendFireTrail } from '../../domain/issue/issue.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { ThreadRepositoryPort } from '../../domain/thread/thread-repository.port.ts';

export interface IssueRunStartTrailPorts {
  issues: IssueRepositoryPort;
  threads: ThreadRepositoryPort;
  events: IssueEventsPort;
  transactions: OrgTransactionPort;
}

export interface IssueRunStartTrailInput {
  orgId: string;
  threadId: string;
  runId: string;
}

export async function recordIssueRunStarted(
  ports: IssueRunStartTrailPorts,
  input: IssueRunStartTrailInput,
): Promise<void> {
  await ports.transactions.runInTransaction(
    input.orgId,
    async () => {
      const thread = await ports.threads.findById(input.orgId, input.threadId);
      if (thread === undefined || thread.issueId === undefined || thread.issueId === null) {
        return;
      }
      const issue = await ports.issues.findById(input.orgId, thread.issueId);
      if (issue === undefined) {
        return;
      }
      const queued = issue.fireTrail.find(
        (entry) => entry.runId === input.runId && entry.outcome === 'queued',
      );
      if (queued === undefined) {
        return;
      }
      if (
        issue.fireTrail.some((entry) => entry.runId === input.runId && entry.outcome === 'fired')
      ) {
        return;
      }
      const now = new Date().toISOString();
      const updated = await ports.issues.update(input.orgId, issue.id, {
        fireTrail: appendFireTrail(issue.fireTrail, {
          agentId: queued.agentId,
          statusKey: queued.statusKey,
          ...(queued.ruleId === undefined ? {} : { ruleId: queued.ruleId }),
          runId: input.runId,
          reason: queued.reason,
          outcome: 'fired',
          at: now,
        }),
        blockedReason: null,
        updatedAt: now,
      });
      ports.transactions.afterCommit(input.orgId, () => {
        ports.events.emit(input.orgId, { type: 'issue', issue: updated });
      });
    },
    'issue run start trail',
  );
}
