import type { CapabilityScope } from '../../domain/pack.ts';
import type { ThreadHistoryQuery, ThreadSearchQuery, ThreadsPort } from '../../ports/threads.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { createThreadManageTool } from './create-thread-manage-tool.ts';
import { createThreadReadTool } from './create-thread-read-tool.ts';
import { runGuard } from './run-guard.ts';

export interface CreateThreadToolsParams {
  threads: ThreadsPort;
  resolveScope: () => CapabilityScope;
}

interface ThreadWakeToolInput {
  threadId: string;
  text: string;
  dedupKey?: string;
}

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
    tool('threads_history', {
      group: 'thread',
      description:
        'Read older conversational messages of a thread before the current window. Returns only people messages and final answers of completed runs — intermediate assistant text and tool outputs are journal-only (threads action "tail"); an active run has no final answer yet. Page back with beforeSeq; nothing older exists if the channel note says the whole conversation is already in your context. threads_search finds a specific phrase.',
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
        'Full-text search over thread transcripts. All query terms must match and the last term is a prefix. Matches only people messages and final answers of completed runs — tool outputs and the current run are not searchable (threads action "tail" for this run). Returns snippets with threadId and threadSeq, newest first; pass them to threads_history for the surrounding messages.',
      operations: ['read'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'Words to match in message text; all must match, last word is a prefix.',
          },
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
            description: 'Thread to wake; must be visible in threads action "list".',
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
            description: 'Group thread id from threads action "list" (default: this chat).',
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
    createThreadReadTool(deps),
    createThreadManageTool(deps),
  ];
}
