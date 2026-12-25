import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadHistoryQuery, ThreadSearchQuery, ThreadsPort } from '../../ports/threads.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { createThreadAuthoringTools } from './create-thread-authoring-tools.ts';
import { runGuard } from './run-guard.ts';

export interface CreateThreadToolsParams {
  threads: ThreadsPort;
  resolveScope: () => CapabilityScope;
}

interface ThreadTailToolInput {
  threadId?: string;
  limit?: number;
}

interface ThreadWakeToolInput {
  threadId: string;
  text: string;
  dedupKey?: string;
}

interface ThreadInboxToolInput {
  threadId?: string;
  limit?: number;
}

interface ThreadListToolInput {
  compact?: boolean;
  limit?: number;
  offset?: number;
}

const TAIL_DEFAULT_LIMIT = 20;
const INBOX_DEFAULT_LIMIT = 20;
const THREADS_LIST_DEFAULT_LIMIT = 50;
const THREADS_LIST_MAX_LIMIT = 200;
const SEARCH_SCOPES = ['thread', 'org'];

interface ThreadMemberInput {
  action?: unknown;
  threadId?: string;
  agentId: string;
}

export const THREAD_MEMBER_ACTIONS = ['add', 'remove'] as const;
export type ThreadMemberAction = (typeof THREAD_MEMBER_ACTIONS)[number];

function isThreadMemberAction(value: unknown): value is ThreadMemberAction {
  return typeof value === 'string' && (THREAD_MEMBER_ACTIONS as readonly unknown[]).includes(value);
}

export function createThreadTools(deps: CreateThreadToolsParams): ToolDefinition[] {
  return [
    tool('threads_list', {
      group: 'thread',
      description:
        "List active threads in this project (archived threads are omitted). Returns { threads, count, total, offset, limit, nextOffset?, currentThreadId, currentThreadInPage?, hint }. current=true is THIS chat; currentThreadId is always this chat's id (or null) and currentThreadInPage: false appears when this chat is not on the returned page. Paginate with limit 1..200 (default 50) and offset (default 0); nextOffset is present when more threads remain. Each row: { id, title, kind, agentId, agentName, members, current }; compact: true omits members and returns memberCount instead. Use threads_tail to read a thread's event journal (runs, failures, comments). Personal threads (chat, issue) hold one agent member (agentId is null when the agent departed); group threads list every member actor, including people. Address people and agents by @handle in group threads.",
      input: {
        type: 'object',
        properties: {
          compact: {
            type: 'boolean',
            description:
              'Return light rows {id, title, kind, agentId, agentName, current, memberCount} without the members array. Default false.',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: THREADS_LIST_MAX_LIMIT,
            description: `Maximum threads per page, 1..${THREADS_LIST_MAX_LIMIT}. Default ${THREADS_LIST_DEFAULT_LIMIT}.`,
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'Number of threads to skip before the page. Default 0.',
          },
        },
        additionalProperties: false,
      },
      execute: async (raw) =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const input = (raw ?? {}) as ThreadListToolInput;
          const compact = input.compact === true;
          const offset = input.offset ?? 0;
          const limit = input.limit ?? THREADS_LIST_DEFAULT_LIMIT;
          const allThreads = await deps.threads.list(scope);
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
            hint: 'To see what happened inside a thread (run events, failures, comments), call threads_tail with its threadId; load it via load_tools if not loaded yet. Use threads_history or threads_search for thread transcripts.',
          };
        }),
    }),
    tool('threads_history', {
      group: 'thread',
      description:
        'Read older conversational messages of a thread before the current window. Returns only people messages and final answers of completed runs — intermediate assistant text and tool outputs are journal-only (threads_tail); an active run has no final answer yet. Page back with beforeSeq; nothing older exists if the channel note says the whole conversation is already in your context. threads_search finds a specific phrase.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread to read (default: this chat).' },
          beforeSeq: {
            type: 'number',
            description: 'Messages older than this thread sequence; default: the end.',
          },
          limit: { type: 'number', description: 'Page size, at most 50.' },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = (raw ?? {}) as ThreadHistoryQuery;
          return await deps.threads.history(deps.resolveScope(), input);
        }),
    }),
    tool('threads_search', {
      group: 'thread',
      description:
        'Keyword search over thread transcripts. Matches only people messages and final answers of completed runs — tool outputs and the current run are not searchable (threads_tail for this run). Returns snippets with threadId and threadSeq, newest first; pass them to threads_history for the surrounding messages.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match in message text.' },
          scope: {
            type: 'string',
            enum: SEARCH_SCOPES,
            description: 'thread (default) = this chat; org = every thread in the project.',
          },
          threadId: {
            type: 'string',
            description: 'Narrows an org search to one thread, or targets another thread.',
          },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: 'Max hits.' },
        },
        required: ['query'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as ThreadSearchQuery;
          return await deps.threads.search(deps.resolveScope(), input);
        }),
    }),
    tool('threads_tail', {
      group: 'thread',
      description:
        'Last events of a thread (run journal: runId, kind, timestamp, preview). Journal kinds are user, tool, model.usage and run lifecycle events; per-chunk text-delta/reasoning-delta fragments are excluded. Settled tool calls appear once (their completion row); a tool call still without a result appears as its request row. This is the way to recall your own tool activity of the current run — threads_history only holds people messages and final answers. threadId comes from threads_list rows or manager_pulse failedThreads; omit it for this chat. load missing tools via load_tools. limit 1..100, default 20.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread to read (default: this chat).' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as ThreadTailToolInput;
          return await deps.threads.tail(deps.resolveScope(), {
            ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
            limit: input.limit ?? TAIL_DEFAULT_LIMIT,
          });
        }),
    }),
    tool('threads_wake', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'write',
      description:
        'Wake the agent of a thread with a message. It goes into the thread inbox and never interrupts a tool call or model step in progress: thread idle → a run starts now; run active → queued, delivered when it finishes; parked in a wait → delivered after the wait resolves. Group threads are rejected: address the agent in the group chat instead. Returns { status: delivered (runId), queued (reason active_run|pending_ask) or coalesced }.',
      input: {
        type: 'object',
        properties: {
          threadId: {
            type: 'string',
            description: 'Thread to wake; must be visible in threads_list.',
          },
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 8000,
            description: 'Message for the thread agent.',
          },
          dedupKey: {
            type: 'string',
            minLength: 1,
            maxLength: 128,
            description:
              'Idempotency key: the same key enqueues at most once per thread, ever — safe to retry. For a recurring wake put the date in the key (e.g. daily-2026-12-01), else later days coalesce into the first. Omit to always enqueue.',
          },
        },
        required: ['threadId', 'text'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.wake === undefined) {
            throw new Error('threads_wake is unavailable: thread wake is not wired on this host');
          }
          const input = raw as ThreadWakeToolInput;
          return await deps.threads.wake(deps.resolveScope(), input.threadId, {
            text: input.text,
            ...(input.dedupKey === undefined ? {} : { dedupKey: input.dedupKey }),
          });
        }),
    }),
    tool('threads_inbox', {
      group: 'thread',
      operations: ['read'],
      sideEffect: 'read',
      description:
        'List the undelivered inbox items of a thread in FIFO order: {itemId, text, origin, targetRunId, clientEventId, queuedAt}. Items with a targetRunId steer that run at its next safe point; the rest are delivered as new input when the thread drains (after the active run or a signalled wait settles; a delayMs sleep is preempted by the message). Delivered items disappear from the list — use threads_wake to enqueue one. threadId comes from threads_list; omit it for this chat. limit 1..100, default 20.',
      input: {
        type: 'object',
        properties: {
          threadId: {
            type: 'string',
            description: 'Thread whose queue to read (default: this chat).',
          },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        required: [],
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.queue === undefined) {
            throw new Error('threads_inbox is unavailable: thread queue is not wired on this host');
          }
          const input = raw as ThreadInboxToolInput;
          return await deps.threads.queue(deps.resolveScope(), {
            ...(input.threadId === undefined ? {} : { threadId: input.threadId }),
            limit: input.limit ?? INBOX_DEFAULT_LIMIT,
          });
        }),
    }),
    tool('threads_member', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'write',
      description:
        'Add or remove an agent in a group thread you are a member of by action. action "add" adds the agent: people membership stays owner-managed, and personal chat/issue threads hold exactly one agent (use automation_create with targetKind "new" instead); returns { thread: { id, title, kind, agentId, agentName, members }, added: agentId }. action "remove" removes the agent: the last agent cannot be removed (delete the thread instead), and the thread auto-reply agent falls back to a remaining member; returns { thread, removed: agentId }.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...THREAD_MEMBER_ACTIONS],
            description:
              'add = add the agent to the group thread; remove = remove the agent from it.',
          },
          threadId: {
            type: 'string',
            description: 'Group thread id from threads_list (default: this chat).',
          },
          agentId: { type: 'string', description: 'Agent id from agents_list.' },
        },
        required: ['action', 'agentId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as ThreadMemberInput;
          const action = input.action;
          if (!isThreadMemberAction(action)) {
            return {
              error: `unknown action: ${JSON.stringify(action)}; valid actions: ${THREAD_MEMBER_ACTIONS.join(', ')}. Use action "add" to add an agent to a group thread, or "remove" to remove one.`,
            };
          }
          const scope = deps.resolveScope();
          const threadId = input.threadId ?? scope.threadId;
          if (action === 'add') {
            if (deps.threads.addAgent === undefined) {
              throw new Error(
                'threads_member is unavailable: thread membership is not wired on this host',
              );
            }
            return {
              thread: await deps.threads.addAgent(scope, threadId, input.agentId),
              added: input.agentId,
            };
          }
          if (deps.threads.removeAgent === undefined) {
            throw new Error(
              'threads_member is unavailable: thread membership is not wired on this host',
            );
          }
          return {
            thread: await deps.threads.removeAgent(scope, threadId, input.agentId),
            removed: input.agentId,
          };
        }),
    }),
    ...createThreadAuthoringTools(deps),
  ];
}
