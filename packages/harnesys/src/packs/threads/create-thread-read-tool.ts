import { type ToolDefinition, tool } from '../../ports/tools.ts';
import type { CreateThreadToolsParams } from './create-thread-tools.ts';
import { runGuard } from './run-guard.ts';

export const THREADS_READ_ACTIONS = ['list', 'tail', 'inbox'] as const;
export type ThreadsReadAction = (typeof THREADS_READ_ACTIONS)[number];

const TAIL_DEFAULT_LIMIT = 20;
const INBOX_DEFAULT_LIMIT = 20;
const THREADS_LIST_DEFAULT_LIMIT = 50;
const THREADS_LIST_MAX_LIMIT = 200;

const ACTION_FIELDS: Record<ThreadsReadAction, readonly string[]> = {
  list: ['compact', 'limit', 'offset'],
  tail: ['threadId', 'limit'],
  inbox: ['threadId', 'limit'],
};

interface ThreadsReadInput {
  action?: unknown;
  threadId?: string;
  compact?: boolean;
  limit?: number;
  offset?: number;
}

function hasReadAction(value: unknown): value is ThreadsReadAction {
  return typeof value === 'string' && (THREADS_READ_ACTIONS as readonly unknown[]).includes(value);
}

function shown(value: unknown): string {
  return JSON.stringify(value) ?? String(value);
}

function rejectFieldsForAction(input: ThreadsReadInput, action: ThreadsReadAction): void {
  const allowed = new Set<string>(ACTION_FIELDS[action]);
  const rejected = Object.keys(input).filter((key) => key !== 'action' && !allowed.has(key));
  if (rejected.length > 0) {
    throw new Error(
      `threads action "${action}" does not accept ${rejected.join(', ')}; valid fields for "${action}": ${['action', ...allowed].join(', ')}`,
    );
  }
}

function readLimit(
  action: ThreadsReadAction,
  value: number | undefined,
  max: number,
  fallback: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value < 1 || value > max) {
    throw new Error(
      `threads action "${action}" limit must be an integer between 1 and ${max} (got ${shown(value)}).`,
    );
  }
  return value;
}

function listPage(deps: CreateThreadToolsParams, input: ThreadsReadInput): Promise<unknown> {
  const scope = deps.resolveScope();
  const compact = input.compact === true;
  const offset = input.offset ?? 0;
  const limit = readLimit('list', input.limit, THREADS_LIST_MAX_LIMIT, THREADS_LIST_DEFAULT_LIMIT);
  return deps.threads.list(scope).then((allThreads) => {
    const total = allThreads.length;
    const page = allThreads.slice(offset, offset + limit);
    const count = page.length;
    const nextOffset = offset + count < total ? offset + count : undefined;
    const currentThreadId = scope.threadId ?? null;
    const currentInPage =
      currentThreadId !== null && page.some((row) => row.id === currentThreadId);
    return {
      threads: page.map((row) =>
        compact
          ? {
              id: row.id,
              title: row.title,
              kind: row.kind,
              agentId: row.agentId,
              agentName: row.agentName,
              current: row.id === scope.threadId,
              memberCount: row.members.length,
            }
          : {
              id: row.id,
              title: row.title,
              kind: row.kind,
              agentId: row.agentId,
              agentName: row.agentName,
              members: row.members.map((member) => ({
                actorId: member.actorId,
                kind: member.kind,
                displayName: member.displayName,
                handle: member.handle,
                agentId: member.agentId,
                role: member.role,
              })),
              current: row.id === scope.threadId,
            },
      ),
      count,
      total,
      offset,
      limit,
      ...(nextOffset === undefined ? {} : { nextOffset }),
      currentThreadId,
      ...(currentThreadId !== null && !currentInPage ? { currentThreadInPage: false } : {}),
      hint: 'To see what happened inside a thread (run events, failures, comments), call threads action "tail" with its threadId; load it via load_tools if not loaded yet. Use threads_history or threads_search for thread transcripts.',
    };
  });
}

async function tailPage(deps: CreateThreadToolsParams, input: ThreadsReadInput): Promise<unknown> {
  const limit = readLimit('tail', input.limit, 100, TAIL_DEFAULT_LIMIT);
  return await deps.threads.tail(deps.resolveScope(), {
    ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
    limit,
  });
}

async function inboxPage(deps: CreateThreadToolsParams, input: ThreadsReadInput): Promise<unknown> {
  if (deps.threads.queue === undefined) {
    throw new Error(
      'threads action "inbox" is unavailable: thread queue is not wired on this host',
    );
  }
  const limit = readLimit('inbox', input.limit, 100, INBOX_DEFAULT_LIMIT);
  return await deps.threads.queue(deps.resolveScope(), {
    ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
    limit,
  });
}

export function createThreadReadTool(deps: CreateThreadToolsParams): ToolDefinition {
  return tool('threads', {
    group: 'thread',
    operations: ['read'],
    operationsFor: (input) =>
      hasReadAction((input as ThreadsReadInput | undefined)?.action) ? ['read'] : [],
    sideEffect: 'read',
    description:
      'Inspect threads of this project by action. action "list": active threads (archived omitted) with pagination (limit 1..200 default 50, offset default 0; compact omits members and returns memberCount); current=true is THIS chat. action "tail": last run-journal events of this thread or another thread (threadId optional, limit 1..100 default 20) — the way to recall tool activity and see runs, failures and comments. action "inbox": list the thread undelivered inbox items FIFO (threadId optional, limit 1..100 default 20). For transcripts use threads_history or threads_search; to message a thread use threads_wake; to create, edit or delete threads use threads_manage.',
    input: {
      type: 'object',
      properties: {
        action: {
          type: 'string',
          enum: [...THREADS_READ_ACTIONS],
          description:
            'list = active threads; tail = last run-journal events; inbox = undelivered queue items.',
        },
        threadId: {
          type: 'string',
          description:
            'Thread id from action "list". Optional for tail and inbox (default: this chat).',
        },
        compact: {
          type: 'boolean',
          description:
            'list: return light rows {id, title, kind, agentId, agentName, current, memberCount} without members. Default false.',
        },
        limit: {
          type: 'integer',
          minimum: 1,
          maximum: THREADS_LIST_MAX_LIMIT,
          description: 'list: 1..200 default 50; tail/inbox: 1..100 default 20.',
        },
        offset: {
          type: 'integer',
          minimum: 0,
          description: 'list: number of threads to skip before the page. Default 0.',
        },
      },
      required: ['action'],
    },
    execute: async (raw) =>
      runGuard(async () => {
        const input = (raw ?? {}) as ThreadsReadInput;
        if (!hasReadAction(input.action)) {
          throw new Error(
            `unknown action: ${shown(input.action)}; valid actions for threads: ${THREADS_READ_ACTIONS.join(', ')}. Use "list" for active threads, "tail" for run events, or "inbox" for undelivered messages.`,
          );
        }
        rejectFieldsForAction(input, input.action);
        if (input.action === 'list') {
          return await listPage(deps, input);
        }
        if (input.action === 'tail') {
          return await tailPage(deps, input);
        }
        return await inboxPage(deps, input);
      }),
  });
}
