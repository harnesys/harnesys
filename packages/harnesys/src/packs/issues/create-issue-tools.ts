import type { CapabilityScope } from '../../domain/pack.ts';
import type {
  AssigneeKind,
  IssueDependencyType,
  IssueListFilter,
  IssueTrackerPort,
  IssueTransitionResult,
  IssueType,
} from '../../ports/issue-tracker.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { BATCH_CALL_HINT, runBatch } from './batch.ts';
import { createIssueAssignTools } from './create-issue-assign-tools.ts';
import { createIssueEscalationTools } from './create-issue-escalation-tools.ts';
import { runGuard } from './run-guard.ts';
export const ISSUE_TYPES: IssueType[] = [
  'task',
  'bug',
  'research',
  'feature',
  'improvement',
  'review',
];
export const DEPENDENCY_TYPES: IssueDependencyType[] = ['blocks', 'relates', 'duplicate'];
export const ASSIGNEE_KINDS: AssigneeKind[] = ['user', 'agent', 'none'];
export interface CreateIssueToolsParams {
  issues: IssueTrackerPort;
  resolveScope: () => CapabilityScope;
}
interface IssueMoveEntry {
  issueId: string;
  to: string;
  assigneeActorId?: string;
  assigneeAgentId?: string;
  comment?: string;
}
interface IssueMoveToolInput extends Partial<IssueMoveEntry> {
  moves?: IssueMoveEntry[];
}
interface IssueGetInput {
  issueId: string;
}
interface IssueNudgeToolInput {
  issueId?: string;
  issueIds?: string[];
}
interface IssueRedispatchToolInput {
  issueId: string;
  agentId?: string;
}
interface IssueListToolInput {
  boardId?: string;
  statusKey?: string;
  assigneeActorId?: string;
  assigneeKind?: AssigneeKind;
  assigneeAgentId?: string;
  labelId?: string;
  priority?: number;
  type?: IssueType;
  includeArchived?: boolean;
  limit?: number;
}
interface IssueArchiveToolInput {
  issueId?: string;
  issueIds?: string[];
  archived?: boolean;
}
interface IssueCommentEntry {
  issueId: string;
  body: string;
}
interface IssueCommentToolInput {
  issueId?: string;
  body?: string;
  comments?: IssueCommentEntry[];
}
function suppressedMoves(items: IssueTransitionResult[]) {
  return items.flatMap((moved) =>
    moved.fireSuppressed === undefined
      ? []
      : [{ issueId: moved.id, fireSuppressed: moved.fireSuppressed }],
  );
}
const issueMoveProperties = {
  issueId: { type: 'string' },
  to: { type: 'string', description: 'Target board status key (free transition)' },
  assigneeActorId: {
    type: 'string',
    description: 'Canonical actor id from org_directory (person or agent).',
  },
  assigneeAgentId: {
    type: 'string',
    description: 'Deprecated alias for an agent assignee; mapped to the agent actor.',
  },
  comment: { type: 'string' },
};
const issueCommentProperties = {
  issueId: { type: 'string' },
  body: { type: 'string' },
};
export function createIssueTools(deps: CreateIssueToolsParams): ToolDefinition[] {
  const moveEntry = (scope: CapabilityScope, entry: IssueMoveEntry) =>
    deps.issues.move(scope, entry.issueId, {
      to: entry.to,
      ...(entry.assigneeActorId !== undefined ? { assigneeActorId: entry.assigneeActorId } : {}),
      ...(entry.assigneeAgentId !== undefined ? { assigneeAgentId: entry.assigneeAgentId } : {}),
      comment: entry.comment,
    });
  return [
    ...createIssueAssignTools(deps),
    ...createIssueEscalationTools(deps),
    tool('issue_move', {
      group: 'issues',
      description: `Move issues to another column by status key (transitions are free within the board): one issueId/to or a moves batch. Optional assigneeActorId override per entry (canonical; people and agents) or the deprecated assigneeAgentId agent alias; an agent fires in a started column, a person never starts a run, omit to keep the current assignee. A move onto a started column with open blocks dependencies succeeds but fires no agent: the result then carries fireSuppressed naming the open blocker issues. The result carries ruleTrace: ruleId is the rule that assigned this move (null when an explicit assignee decided it), matchedRuleIds lists every rule whose trigger and conditions matched, and skippedRules explains suppressed rules — disabled, dead-ref (the rule points at a missing label, agent or status), assignment-taken (a rule earlier by position already decided the assignee; its other actions still applied), unresolved-target, departed-target, or unsupported-target (the rule target cannot take the assignment or notification). A rule missing from ruleTrace did not match the trigger or conditions. A batch applies entries one by one and reports { moved, failed, suppressed, moves }: moves carries each successful entry's full result including its ruleTrace and fireSuppressed, suppressed lists entries that fired no agent. ${BATCH_CALL_HINT}`,
      input: {
        type: 'object',
        properties: {
          ...issueMoveProperties,
          moves: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueMoveProperties,
              required: ['issueId', 'to'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueMoveToolInput;
          if (input.moves !== undefined) {
            if (input.issueId !== undefined || input.to !== undefined) {
              throw new Error('Provide either issueId/to or moves, not both');
            }
            const outcome = await runBatch(
              input.moves,
              'moves',
              (entry) => moveEntry(scope, entry),
              (entry, error) => ({ issueId: entry.issueId, to: entry.to, error }),
            );
            const suppressed = suppressedMoves(outcome.items);
            return {
              moved: outcome.done,
              failed: outcome.failed,
              suppressed,
              moves: outcome.items,
            };
          }
          if (input.issueId === undefined || input.to === undefined) {
            throw new Error('Provide issueId and to, or a moves array');
          }
          return await moveEntry(scope, { ...input, issueId: input.issueId, to: input.to });
        }),
    }),
    tool('issue_nudge', {
      group: 'issues',
      description: `Re-fire the assigned agent on issues in a started status (falls back to the column rule agent): one issueId or an issueIds batch. Use after editing description/title so the agent sees fresh content. Refuses a card blocked by a rule guard — satisfy the guard or use issue_redispatch to force a run. Resets the last-fired guard. A batch applies one by one and reports { nudged, failed }. ${BATCH_CALL_HINT}`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          issueIds: { type: 'array', items: { type: 'string' } },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueNudgeToolInput;
          if (input.issueIds !== undefined) {
            if (input.issueId !== undefined) {
              throw new Error('Provide either issueId or issueIds, not both');
            }
            const outcome = await runBatch(
              input.issueIds,
              'issueIds',
              (issueId) => deps.issues.nudge(scope, issueId),
              (issueId, error) => ({ issueId, error }),
            );
            return { nudged: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined) {
            throw new Error('Provide issueId or an issueIds array');
          }
          return await deps.issues.nudge(scope, input.issueId);
        }),
    }),
    tool('issue_redispatch', {
      group: 'issues',
      description:
        'Force a fresh dispatch attempt on an issue in a started status (clears blockedReason/retryAt); defaults to the current assignee or the column rule agent, optional agentId override. Errors if the status is not started or an execution is already active. Use to retry a suppressed/busy card without moving it.',
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          agentId: { type: 'string' },
        },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueRedispatchToolInput;
          return await deps.issues.redispatch(scope, input.issueId, input.agentId);
        }),
    }),
    tool('issue_archive', {
      group: 'issues',
      description: `Hide issues from the active board without deleting them: one issueId or an issueIds batch. Archived issues drop out of issue_list by default but stay readable with issue_get and issue_list includeArchived=true, and are restored with archived=false. Archiving is silent (no confirmation dialog); use it to keep boards clean after finished work, and delete only when the record is truly unwanted. A batch applies one by one and reports { updated, failed }. ${BATCH_CALL_HINT}`,
      input: {
        type: 'object',
        properties: {
          issueId: { type: 'string' },
          issueIds: { type: 'array', items: { type: 'string' } },
          archived: {
            type: 'boolean',
            description: 'true (default) archives, false restores the issue to the board',
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueArchiveToolInput;
          const archived = input.archived ?? true;
          if (input.issueIds !== undefined) {
            if (input.issueId !== undefined) {
              throw new Error('Provide either issueId or issueIds, not both');
            }
            const outcome = await runBatch(
              input.issueIds,
              'issueIds',
              (issueId) => deps.issues.archive(scope, issueId, archived),
              (issueId, error) => ({ issueId, error }),
            );
            return { updated: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined) {
            throw new Error('Provide issueId or an issueIds array');
          }
          return await deps.issues.archive(scope, input.issueId, archived);
        }),
    }),
    tool('issue_get', {
      group: 'issues',
      description:
        'Full issue view: comments, subtasks, dependencies/dependents, attachments and board automation rules (which teammate picks the issue up in a status). assignee is {id, kind, displayName}; dispatch is an explicit {kind:"agent"|"human"|"none"} state (a person never has a run). Rules run in ascending position (ties by creation time, then id) and the first assign or unassign decides the assignee: fireTrail entries record dispatch attempts (fired, thread-busy, failed, suppressed) and carry ruleId only for the rule that assigned the card (absent when an explicit assignee set it), and launchPreview.ruleId names the rule that assigns the issue in its current status (null only when the assignee was set explicitly and no matching rule assigns the same actor). A fireTrail entry is {agentId, statusKey, ruleId?, reason, outcome, error?, retryAt?, at} with reason rule or override. assigneeAgentId is a derived compatibility field for agent assignees; use assignee.id and assignee.kind. Losing rules never appear in fireTrail — use the ruleTrace of issue_move to see matched and suppressed rules.',
      input: {
        type: 'object',
        properties: { issueId: { type: 'string' } },
        required: ['issueId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          return await deps.issues.get(scope, (raw as IssueGetInput).issueId);
        }),
    }),
    tool('issue_list', {
      group: 'issues',
      description:
        'List issues with filters: board, status, assignee actor, assignee kind (user/agent/none), label, priority, type. assigneeAgentId is accepted as a deprecated agent filter alias. Archived issues are hidden unless includeArchived=true (use it for periodic review of finished work). limit defaults to 50, max 200.',
      input: {
        type: 'object',
        properties: {
          boardId: { type: 'string' },
          statusKey: {
            type: 'string',
            description: 'Board status key (see issue_board_list statuses)',
          },
          assigneeActorId: { type: 'string', description: 'Canonical actor id.' },
          assigneeKind: { type: 'string', enum: ASSIGNEE_KINDS },
          assigneeAgentId: { type: 'string', description: 'Deprecated agent filter alias.' },
          labelId: { type: 'string' },
          priority: { type: 'integer', minimum: 1, maximum: 4 },
          type: { type: 'string', enum: ISSUE_TYPES },
          includeArchived: {
            type: 'boolean',
            description: 'Include archived issues (default false)',
          },
          limit: { type: 'integer', minimum: 1, maximum: 200 },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueListToolInput;
          const filter: IssueListFilter = {
            boardId: input.boardId,
            statusKey: input.statusKey,
            assigneeActorId: input.assigneeActorId,
            assigneeKind: input.assigneeKind,
            assigneeAgentId: input.assigneeAgentId,
            labelId: input.labelId,
            priority: input.priority,
            type: input.type,
            includeArchived: input.includeArchived,
            limit: input.limit,
          };
          return { items: await deps.issues.list(scope, filter) };
        }),
    }),
    tool('issue_comment', {
      group: 'issues',
      description: `Add comments to issues on behalf of this agent: one issueId/body or a comments batch. A batch applies one by one and reports { commented, failed }. ${BATCH_CALL_HINT}`,
      input: {
        type: 'object',
        properties: {
          ...issueCommentProperties,
          comments: {
            type: 'array',
            items: {
              type: 'object',
              properties: issueCommentProperties,
              required: ['issueId', 'body'],
            },
          },
        },
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = raw as IssueCommentToolInput;
          if (input.comments !== undefined) {
            if (input.issueId !== undefined || input.body !== undefined) {
              throw new Error('Provide either issueId/body or comments, not both');
            }
            const outcome = await runBatch(
              input.comments,
              'comments',
              (entry) => deps.issues.comment(scope, entry.issueId, entry.body),
              (entry, error) => ({ issueId: entry.issueId, error }),
            );
            return { commented: outcome.done, failed: outcome.failed };
          }
          if (input.issueId === undefined || input.body === undefined) {
            throw new Error('Provide issueId and body, or a comments array');
          }
          return await deps.issues.comment(scope, input.issueId, input.body);
        }),
    }),
  ];
}
