import type {
  ActorKind,
  ActorRef,
  ActorStatus,
  AssignmentTarget,
  IssuePublic,
} from '@harnesys/contracts';
import type { ActorRecord } from '../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../domain/actor/actor-directory.port.ts';
import type { IssueRecord } from '../../domain/issue/issue.ts';
import type { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import type { AssignmentService } from './assignment.service.ts';
import type { MemoryIssues } from './create-issue.use-case.fakes.ts';
import type { IssuePublicService } from './issue-public.service.ts';
import type { RuleDirectoryService } from './rule-directory.service.ts';
import type { RuleNotifier } from './rule-notifier.ts';

function actorRef(id: string, kind: ActorKind, status: ActorStatus): ActorRef {
  return {
    id,
    kind,
    displayName: id,
    handle: null,
    avatar: null,
    color: null,
    status,
  };
}

interface StubAssignAgentInput {
  orgId: string;
  issueId: string;
  agentId: string;
  byActorId: string | null;
}

interface StubUnassignInput {
  orgId: string;
  issueId: string;
  byActorId: string | null;
}

interface StubAssignInput {
  orgId: string;
  issueId: string;
  target: AssignmentTarget;
  byActorId: string | null;
}

function stubActorRecord(actorId: string, kind: ActorKind): ActorRecord {
  return {
    id: actorId,
    orgId: 'org-1',
    kind,
    refId: actorId.startsWith('actor-') ? actorId.slice('actor-'.length) : actorId,
    displayName: actorId,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: new Date(0).toISOString(),
    updatedAt: new Date(0).toISOString(),
  };
}

export function stubActorDirectory(): ActorDirectoryPort {
  return {
    findByRef: async (_orgId: string, kind: ActorKind, refId: string) =>
      stubActorRecord(`actor-${refId}`, kind),
    findById: async (_orgId: string, actorId: string) =>
      stubActorRecord(actorId, actorId.includes('agent') ? 'agent' : 'user'),
    list: async () => [],
    listAll: async () => [],
    listUnitsByActorIds: async () => [],
    listAgentOwners: async () => [],
    create: async (input: { refId: string; kind: ActorKind }) =>
      stubActorRecord(input.refId, input.kind),
    update: async () => null,
  } as never;
}

export function stubRuleDirectory(): RuleDirectoryService {
  return {
    snapshot: async () => ({
      actors: [stubActorRecord('actor-agent-1', 'agent'), stubActorRecord('actor-user-1', 'user')],
      agents: [
        {
          id: 'agent-1',
          status: 'active',
        },
      ],
      departments: [],
      memberships: [],
      orgRoleActorIds: { owner: ['actor-user-1'], admin: [] },
    }),
  } as never;
}

export function stubRuleNotifier(): RuleNotifier {
  return { deliver: async () => {} } as never;
}

export function stubAssignments(issues: MemoryIssues): AssignmentService {
  return {
    assign: async (input: StubAssignInput) => {
      const current = await issues.findById(input.orgId, input.issueId);
      if (current === undefined) {
        throw new Error(`issue not found: ${input.issueId}`);
      }
      if (input.target.kind !== 'actor') {
        throw new Error('stub only supports actor targets');
      }
      const kind: ActorKind = input.target.actorId.includes('agent') ? 'agent' : 'user';
      const updated: IssueRecord = {
        ...current,
        assigneeAgentId: kind === 'agent' ? input.target.actorId.replace('actor-', '') : null,
        assigneeActorId: input.target.actorId,
        assignee: actorRef(input.target.actorId, kind, 'active'),
        assignedByActorId: input.byActorId,
        assignedBy: input.byActorId === null ? null : actorRef(input.byActorId, 'user', 'active'),
        assignedAt: new Date().toISOString(),
      };
      issues.rows.set(input.issueId, updated);
      return { issue: updated, assignment: null, changed: true };
    },
    resolveTargetActor: async (_orgId: string, _issue: IssueRecord, target: AssignmentTarget) => {
      if (target.kind !== 'actor') {
        throw new Error('stub only supports actor targets');
      }
      return stubActorRecord(target.actorId, target.actorId.includes('agent') ? 'agent' : 'user');
    },
    assignAgent: async (input: StubAssignAgentInput) => {
      const current = await issues.findById(input.orgId, input.issueId);
      if (current === undefined) {
        throw new Error(`issue not found: ${input.issueId}`);
      }
      const actorId = `actor-${input.agentId}`;
      const updated: IssueRecord = {
        ...current,
        assigneeAgentId: input.agentId,
        assigneeActorId: actorId,
        assignee: actorRef(actorId, 'agent', 'active'),
        assignedByActorId: input.byActorId,
        assignedBy: input.byActorId === null ? null : actorRef(input.byActorId, 'user', 'active'),
        assignedAt: new Date().toISOString(),
      };
      issues.rows.set(input.issueId, updated);
      return { issue: updated, assignment: null, changed: true };
    },
    unassign: async (input: StubUnassignInput) => {
      const current = await issues.findById(input.orgId, input.issueId);
      if (current === undefined) {
        throw new Error(`issue not found: ${input.issueId}`);
      }
      const updated: IssueRecord = {
        ...current,
        assigneeAgentId: null,
        assigneeActorId: null,
        assignee: null,
        assignedByActorId: null,
        assignedBy: null,
        assignedAt: null,
      };
      issues.rows.set(input.issueId, updated);
      return { issue: updated, assignment: null, changed: true };
    },
  } as never;
}

export function stubPublics(): IssuePublicService {
  return {
    one: async (_orgId: string, issue: IssueRecord): Promise<IssuePublic> =>
      ({
        ...issue,
        assigneeKind: issue.assignee?.kind ?? 'none',
        worktree: null,
        dispatch: { kind: 'none' },
      }) as never,
    many: async (_orgId: string, issues: readonly IssueRecord[]): Promise<IssuePublic[]> =>
      issues.map(
        (issue) =>
          ({
            ...issue,
            assigneeKind: issue.assignee?.kind ?? 'none',
            worktree: null,
            dispatch: { kind: 'none' },
          }) as never,
      ),
  } as never;
}

export function stubActingActors(): CollaborationActorResolver {
  return {
    resolve: async () => null,
    resolveRequired: async () => 'actor-user-1',
    resolveAgentActorId: async (_orgId: string, agentId: string) => `actor-${agentId}`,
  } as never;
}
