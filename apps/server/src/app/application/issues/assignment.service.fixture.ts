import type { ActorRef, AssignmentReason } from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type {
  DepartmentMemberRecord,
  DepartmentRecord,
} from '../../domain/department/department.ts';
import { DepartmentMembershipPort } from '../../domain/department/department-membership.port.ts';
import { DepartmentRegistryPort } from '../../domain/department/department-registry.port.ts';
import type { IssueAssignmentInput, IssueRecord } from '../../domain/issue/issue.ts';
import { IssueAssignmentPort } from '../../domain/issue/issue-assignment.port.ts';
import type {
  IssueAssignmentRecord,
  OpenAssignmentCount,
} from '../../domain/issue/issue-assignment.ts';
import { IssueExecutionPort } from '../../domain/issue/issue-execution.port.ts';
import type { IssueExecution } from '../../domain/issue/issue-execution.ts';
import type { StopIssueRunInput } from '../../domain/issue/issue-run-control.port.ts';
import { IssueRunControlPort } from '../../domain/issue/issue-run-control.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { MemoryActorStore } from '../actors/actor-directory.fixture.ts';
import { AssignmentService } from './assignment.service.ts';
import { MemoryIssues } from './create-issue.use-case.fakes.ts';
import {
  issueRecord as memoryIssueRecord,
  RecordingEvents,
} from './dispatch-issue-execution.fakes.ts';

const ORG = 'org-1';
const NOW = '2026-01-01T00:00:00.000Z';

class RecordingAssignments extends IssueAssignmentPort {
  readonly writes: IssueAssignmentInput[] = [];
  readonly rows: IssueAssignmentRecord[] = [];

  constructor(private readonly issues: MemoryIssues) {
    super();
  }

  async write(input: IssueAssignmentInput): Promise<IssueAssignmentRecord> {
    this.writes.push(input);
    const issue = await this.issues.findById(input.orgId, input.issueId);
    if (issue === undefined) {
      throw new Error(`issue not found: ${input.issueId}`);
    }
    await this.issues.update(input.orgId, input.issueId, { updatedAt: input.at });
    const current = await this.issues.findById(input.orgId, input.issueId);
    if (current === undefined) {
      throw new Error(`issue not found: ${input.issueId}`);
    }
    this.issues.rows.set(input.issueId, {
      ...current,
      assigneeActorId: input.toActorId,
      assignee: input.toActorId === null ? null : actorRef(input.toActorId, 'user'),
      assigneeAgentId: null,
      assignedByActorId: input.toActorId === null ? null : input.byActorId,
      assignedBy: null,
      assignedAt: input.toActorId === null ? null : input.at,
    });
    const record: IssueAssignmentRecord = {
      id: crypto.randomUUID(),
      orgId: input.orgId,
      issueId: input.issueId,
      fromActorId: input.fromActorId,
      from: null,
      toActorId: input.toActorId,
      to: input.toActorId === null ? null : actorRef(input.toActorId, 'user'),
      byActorId: input.byActorId,
      by: null,
      reason: input.reason as AssignmentReason,
      ruleId: input.ruleId ?? null,
      escalationEventId: input.escalationEventId ?? null,
      note: input.note ?? null,
      createdAt: input.at,
    };
    this.rows.push(record);
    return record;
  }

  async listByIssue(): Promise<IssueAssignmentRecord[]> {
    return this.rows;
  }

  async countOpenAssignments(): Promise<OpenAssignmentCount[]> {
    return [];
  }
}

class MemoryMemberships extends DepartmentMembershipPort {
  constructor(private readonly rows: DepartmentMemberRecord[]) {
    super();
  }
  async listByOrg(): Promise<DepartmentMemberRecord[]> {
    return this.rows;
  }
  async listByDepartment(_orgId: string, departmentId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.departmentId === departmentId);
  }
  async listByActor(_orgId: string, actorId: string): Promise<DepartmentMemberRecord[]> {
    return this.rows.filter((row) => row.actorId === actorId);
  }
  async find(): Promise<null> {
    return null;
  }
  async upsert(): Promise<never> {
    throw new Error('not used');
  }
  async update(): Promise<null> {
    return null;
  }
  async remove(): Promise<void> {}
}

class MemoryDepartments extends DepartmentRegistryPort {
  constructor(private readonly rows: DepartmentRecord[]) {
    super();
  }
  async list(): Promise<DepartmentRecord[]> {
    return this.rows;
  }
  async findById(_orgId: string, id: string): Promise<DepartmentRecord | undefined> {
    return this.rows.find((row) => row.id === id);
  }
  async findByName(): Promise<undefined> {
    return undefined;
  }
  async insert(): Promise<never> {
    throw new Error('not used');
  }
  async update(): Promise<never> {
    throw new Error('not used');
  }
  async delete(): Promise<void> {}
}

export class StubRunControl extends IssueRunControlPort {
  stops = 0;
  reasons: StopIssueRunInput[] = [];
  async stopActiveRun(input: StopIssueRunInput): Promise<boolean> {
    this.stops += 1;
    this.reasons.push(input);
    return true;
  }
}

class UnusedExecutions extends IssueExecutionPort {
  fail(): never {
    throw new Error('not used');
  }
  findById(): never {
    return this.fail();
  }
  async findActiveByIssue(): Promise<IssueExecution | null> {
    return null;
  }
  findByCorrelationId(): never {
    return this.fail();
  }
  findByRunId(): never {
    return this.fail();
  }
  findLatestByIssue(): never {
    return this.fail();
  }
  listActive(): never {
    return this.fail();
  }
  reserve(): never {
    return this.fail();
  }
  setWorktree(): never {
    return this.fail();
  }
  activate(): never {
    return this.fail();
  }
  setState(): never {
    return this.fail();
  }
  setVerdict(): never {
    return this.fail();
  }
  release(): never {
    return this.fail();
  }
  releaseByRunId(): never {
    return this.fail();
  }
}

export class ImmediateTransactions extends OrgTransactionPort {
  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return await work();
  }

  afterCommit(_orgId: string, work: () => void | Promise<void>): void {
    void work();
  }
}

function actorRef(id: string, kind: 'user' | 'agent'): ActorRef {
  return {
    id,
    kind,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
  };
}

function actor(id: string, kind: 'user' | 'agent', refId: string): ActorRecord {
  return {
    id,
    orgId: ORG,
    kind,
    refId,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: NOW,
    updatedAt: NOW,
  };
}

function issue(): IssueRecord {
  return memoryIssueRecord({
    statusKey: 'todo',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
  });
}

export async function assignmentHarness(parts: {
  executions?: IssueExecutionPort;
  runControl?: StubRunControl;
  notifications?: { calls: unknown[] };
  transactions?: OrgTransactionPort;
}) {
  const issues = new MemoryIssues();
  issues.rows.set('issue-1', issue());
  const assignments = new RecordingAssignments(issues);
  const actors = new MemoryActorStore();
  const user = actor('actor-user-1', 'user', 'user-1');
  const agent = actor('actor-agent-1', 'agent', 'agent-1');
  actors.rows.set(user.id, user);
  actors.rows.set(agent.id, agent);
  const memberships = new MemoryMemberships([
    {
      orgId: ORG,
      departmentId: 'unit-1',
      actorId: user.id,
      role: 'lead',
      isPrimary: true,
      joinedAt: NOW,
    },
    {
      orgId: ORG,
      departmentId: 'unit-1',
      actorId: agent.id,
      role: 'member',
      isPrimary: false,
      joinedAt: NOW,
    },
  ]);
  const departments = new MemoryDepartments([
    {
      id: 'unit-1',
      orgId: ORG,
      name: 'Unit',
      kind: 'department',
      description: '',
      parentId: null,
      createdAt: NOW,
      updatedAt: NOW,
    },
  ]);
  const notifications = {
    calls: [] as unknown[],
    humanAssigned: async (...args: unknown[]) => {
      notifications.calls.push(args);
    },
    departed: async (...args: unknown[]) => {
      notifications.calls.push(args);
    },
  };
  const events = new RecordingEvents();
  const transactions = parts.transactions ?? new ImmediateTransactions();
  const service = new AssignmentService(
    issues,
    assignments,
    parts.executions ?? new UnusedExecutions(),
    parts.runControl ?? new StubRunControl(),
    actors,
    {
      findById: async (_orgId: string, id: string) =>
        id === 'agent-1' ? ({ id, orgId: ORG, status: 'active' } as never) : undefined,
      list: async () => [],
    } as never,
    departments,
    memberships,
    events,
    notifications as never,
    transactions,
  );
  return { service, issues, assignments, actors, notifications, events };
}
