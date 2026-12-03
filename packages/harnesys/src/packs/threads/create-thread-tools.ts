import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadHistoryQuery, ThreadSearchQuery, ThreadsPort } from '../../ports/threads.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';

export interface CreateThreadToolsParams {
  threads: ThreadsPort;
  resolveScope: () => CapabilityScope;
}

interface ThreadTailToolInput {
  threadId: string;
  limit?: number;
}

interface ThreadWakeToolInput {
  threadId: string;
  text: string;
  dedupKey?: string;
}

interface ThreadInboxToolInput {
  threadId: string;
  limit?: number;
}

const TAIL_DEFAULT_LIMIT = 20;
const INBOX_DEFAULT_LIMIT = 20;
const SEARCH_SCOPES = ['thread', 'org'];

async function runGuard<T>(fn: () => Promise<T>): Promise<
  | T
  | {
      error: string;
    }
> {
  try {
    return await fn();
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export function createThreadTools(deps: CreateThreadToolsParams): ToolDefinition[] {
  return [
    tool('threads_list', {
      group: 'thread',
      description:
        "List threads in this project. Use threads_tail to read a thread's event journal (runs, failures, comments). current=true is THIS chat. Personal threads (chat, schedule, webhook, issue) hold one agent member (agentId is null when the agent departed); group threads list every member actor, including people. Address people and agents by @handle in group threads.",
      input: { type: 'object' },
      execute: async () =>
        runGuard(async () => {
          const scope = deps.resolveScope();
          const threads = await deps.threads.list(scope);
          return {
            threads: threads.map((row) => ({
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
            })),
            hint: 'To see what happened inside a thread (run events, failures, comments), call threads_tail with its threadId; load it via load_tools if not loaded yet. Use threads_history or threads_search for thread transcripts.',
          };
        }),
    }),
    tool('threads_history', {
      group: 'thread',
      description:
        'Read older conversational messages of a thread before the current window. Defaults to this thread; pass threadId to read another thread in this project. Only people messages and final answers of completed runs are returned — intermediate assistant text and tool outputs are journal-only (threads_tail); an active run has no final answer yet. Pass beforeSeq to page further back. If the channel note says the whole conversation is already in your context, there is nothing older to read. Use threads_search to find a specific phrase.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread to read. Defaults to this chat.' },
          beforeSeq: {
            type: 'number',
            description: 'Return messages older than this thread sequence. Defaults to the end.',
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
        'Keyword search over thread transcripts. scope=thread (default) searches this thread; scope=org searches every thread in the project, optionally narrowed by threadId. Matches people messages and final answers of completed runs only — tool outputs and the current run are not searchable (use threads_tail for this run). Returns matching snippets with threadId and threadSeq, newest first; pass them to threads_history to read the surrounding messages.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match in message text.' },
          scope: {
            type: 'string',
            enum: SEARCH_SCOPES,
            description: 'thread = this chat, org = every thread in the project.',
          },
          threadId: {
            type: 'string',
            description: 'Restrict an org search to one thread, or target another thread.',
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
        'Last events of a thread (run journal: runId, kind, timestamp, preview). Journal kinds are user, tool, model.usage and run lifecycle events; per-chunk text-delta/reasoning-delta fragments are excluded. Settled tool calls appear once (their completion row); a tool call still without a result appears as its request row. This is the way to recall your own tool activity of the current run — threads_history only holds people messages and final answers. threadId comes from threads_list rows or manager_pulse failedThreads; load missing tools via load_tools. limit 1..100, default 20.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        required: ['threadId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          const input = raw as ThreadTailToolInput;
          return await deps.threads.tail(
            deps.resolveScope(),
            input.threadId,
            input.limit ?? TAIL_DEFAULT_LIMIT,
          );
        }),
    }),
    tool('threads_wake', {
      group: 'thread',
      operations: ['write'],
      sideEffect: 'write',
      description:
        'Wake the agent of a thread with a message. The message goes into the thread inbox (it never interrupts a tool call or model step in progress): thread idle → a new run starts now; a run is active → the message is queued and delivered when that run finishes; the thread is parked in a wait → it is delivered after the wait resolves. dedupKey gives permanent idempotency — the same key enqueues at most once per thread, ever (use it to retry safely; put the date in the key for a recurring wake, e.g. daily-2026-12-01, or later days coalesce into the first); without a key every call enqueues. Group threads are rejected: address the agent in the group chat instead. threadId must be a thread you can see in threads_list. Returns {status: delivered (runId), queued (reason active_run|pending_ask) or coalesced}.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread to wake (from threads_list).' },
          text: {
            type: 'string',
            minLength: 1,
            maxLength: 8000,
            description: 'Message delivered to the thread agent.',
          },
          dedupKey: {
            type: 'string',
            minLength: 1,
            maxLength: 128,
            description:
              'Optional idempotency key: the same key enqueues at most once per thread, ever. Put the date in the key for a recurring wake (e.g. daily-2026-12-01), or later days coalesce into the first. Omit to always enqueue.',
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
        'List the undelivered inbox items of a thread in FIFO order: {itemId, text, origin, targetRunId, clientEventId, queuedAt}. Items with a targetRunId steer that run at its next safe point; the rest are delivered as new input when the thread drains (after the active run or wait settles). Delivered items disappear from the list — use threads_wake to enqueue one. threadId comes from threads_list; limit 1..100, default 20.',
      input: {
        type: 'object',
        properties: {
          threadId: { type: 'string', description: 'Thread whose queue to read.' },
          limit: { type: 'integer', minimum: 1, maximum: 100 },
        },
        required: ['threadId'],
      },
      execute: async (raw) =>
        runGuard(async () => {
          if (deps.threads.queue === undefined) {
            throw new Error('threads_inbox is unavailable: thread queue is not wired on this host');
          }
          const input = raw as ThreadInboxToolInput;
          return await deps.threads.queue(
            deps.resolveScope(),
            input.threadId,
            input.limit ?? INBOX_DEFAULT_LIMIT,
          );
        }),
    }),
  ];
}
