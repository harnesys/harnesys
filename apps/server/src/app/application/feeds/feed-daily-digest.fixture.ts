import { type FeedEntryRefs, type OrgSettings, OrgSettingsSchema } from '@harnesys/contracts';
import type { ApprovalRecord } from '../../domain/approval/approval.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { ORG } from './feeds.use-case.fakes.ts';

export class MemoryOrgSettings extends OrgSettingsPort {
  constructor(private timezone = 'UTC') {
    super();
  }

  override get(): OrgSettings {
    return this.build();
  }

  override async load(): Promise<OrgSettings> {
    return this.build();
  }

  override async set(): Promise<OrgSettings> {
    return this.build();
  }

  override evict(): void {}

  private build(): OrgSettings {
    return OrgSettingsSchema.parse({ timezone: this.timezone });
  }
}

export function emptyRefs(): FeedEntryRefs {
  return {
    threadId: null,
    issueId: null,
    boardId: null,
    workflowId: null,
    workflowRunId: null,
    sourceId: null,
    approvalId: null,
  };
}

export function makeIssue(patch: Partial<IssueRecord> = {}): IssueRecord {
  return {
    id: 'issue-1',
    orgId: ORG,
    boardId: 'board-1',
    title: 'Fix bug',
    description: '',
    statusKey: 'started',
    priority: 2,
    type: 'task',
    assigneeAgentId: null,
    assigneeActorId: null,
    assignee: null,
    assignedByActorId: null,
    assignedBy: null,
    assignedAt: null,
    createdByActorId: null,
    createdBy: null,
    labels: [],
    parentIssueId: null,
    startDate: null,
    dueDate: null,
    closedAt: null,
    fireTrail: [],
    blockedReason: null,
    retryAt: null,
    sourceId: null,
    workspaceSubpath: null,
    branch: null,
    worktreeOnStatus: null,
    archivedAt: null,
    createdAt: '2026-03-01T00:00:00.000Z',
    updatedAt: '2026-03-01T00:00:00.000Z',
    ...patch,
  };
}

export function makeApproval(patch: Partial<ApprovalRecord> = {}): ApprovalRecord {
  return {
    id: 'approval-1',
    runId: 'run-1',
    agentId: 'agent-1',
    threadId: null,
    interruptId: 'interrupt-1',
    kind: 'tool',
    question: 'Allow write?',
    options: ['approve', 'deny'],
    context: { source: 'permission' },
    status: 'pending',
    targetActorId: null,
    decidedBy: null,
    decidedByActorId: null,
    decidedAt: null,
    decisionSeq: 0,
    resumeState: 'pending',
    createdAt: '2026-03-10T01:00:00.000Z',
    archivedAt: null,
    ...patch,
  };
}
