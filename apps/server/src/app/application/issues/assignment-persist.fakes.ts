import type { ActorKind, ActorRef, AssignmentReason } from '@harnesys/contracts';
import type { IssueAssignmentInput } from '../../domain/issue/issue.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type {
  IssueAssignmentRecord,
  OpenAssignmentCount,
} from '../../domain/issue/issue-assignment.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import {
  createTransactionScope,
  runInTransactionScope,
} from '../../domain/persistence/transaction-context.ts';
import type { MemoryIssues } from './create-issue.use-case.fakes.ts';

export interface AssignmentNotificationCalls {
  readonly humanAssigned: unknown[];
  failing: boolean;
}

export function actorKindOf(actorId: string): ActorKind {
  return actorId.startsWith('actor-agent-') ? 'agent' : 'user';
}

export function actorRefOf(actorId: string): ActorRef {
  return {
    id: actorId,
    kind: actorKindOf(actorId),
    displayName: actorId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  };
}

export class FixtureAssignments extends IssueAssignmentPort {
  readonly writes: IssueAssignmentInput[] = [];

  constructor(private readonly issues: MemoryIssues) {
    super();
  }

  async write(input: IssueAssignmentInput): Promise<IssueAssignmentRecord> {
    this.writes.push(input);
    const current = this.issues.rows.get(input.issueId);
    if (current === undefined) {
      throw new Error(`issue not found: ${input.issueId}`);
    }
    const agentId =
      input.toActorId !== null && actorKindOf(input.toActorId) === 'agent'
        ? input.toActorId.slice('actor-'.length)
        : null;
    this.issues.rows.set(input.issueId, {
      ...current,
      assigneeActorId: input.toActorId,
      assigneeAgentId: agentId,
      assignee: input.toActorId === null ? null : actorRefOf(input.toActorId),
      assignedByActorId: input.toActorId === null ? null : input.byActorId,
      assignedBy:
        input.toActorId === null || input.byActorId === null ? null : actorRefOf(input.byActorId),
      assignedAt: input.toActorId === null ? null : input.at,
    });
    return {
      id: `assignment-${this.writes.length}`,
      orgId: input.orgId,
      issueId: input.issueId,
      fromActorId: input.fromActorId,
      from: null,
      toActorId: input.toActorId,
      to: input.toActorId === null ? null : actorRefOf(input.toActorId),
      byActorId: input.byActorId,
      by: null,
      reason: input.reason as AssignmentReason,
      ruleId: input.ruleId ?? null,
      escalationEventId: input.escalationEventId ?? null,
      note: input.note ?? null,
      createdAt: input.at,
    };
  }

  async listByIssue(): Promise<IssueAssignmentRecord[]> {
    return [];
  }

  async countOpenAssignments(): Promise<OpenAssignmentCount[]> {
    return [];
  }
}

export class SnapshotTransactions extends OrgTransactionPort {
  afterCommitFailures = 0;
  private depth = 0;
  private pending: Array<() => void | Promise<void>> = [];

  constructor(private readonly issues: MemoryIssues) {
    super();
  }

  async runInTransaction<T>(orgId: string, work: () => T | Promise<T>): Promise<T> {
    if (this.depth > 0) {
      return await work();
    }
    const snapshot = new Map(this.issues.rows);
    this.depth += 1;
    try {
      const result = await runInTransactionScope(createTransactionScope(orgId), work);
      this.depth -= 1;
      await this.flushAfterCommit();
      return result;
    } catch (error) {
      this.issues.rows.clear();
      for (const [id, row] of snapshot) {
        this.issues.rows.set(id, row);
      }
      this.pending = [];
      throw error;
    } finally {
      this.depth = 0;
    }
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    this.pending.push(work);
  }

  private async flushAfterCommit(): Promise<void> {
    for (const work of this.pending.splice(0)) {
      try {
        await work();
      } catch {
        this.afterCommitFailures += 1;
      }
    }
  }
}
