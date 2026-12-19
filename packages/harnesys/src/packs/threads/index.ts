import { definePack } from '../../domain/pack.ts';
import type { ThreadsPort } from '../../ports/threads.ts';
import { createThreadTools } from './create-thread-tools.ts';

export interface ThreadsCapabilityPorts {
  threads: ThreadsPort;
}

export const threadsCapability = definePack<ThreadsCapabilityPorts, Record<string, unknown>>({
  name: 'threads',
  version: '1.0.0',
  description:
    'Thread tools: threads_list / threads_history / threads_search / threads_tail / threads_wake / threads_inbox / threads_create / threads_update / threads_delete / threads_member_add / threads_member_remove',
  icon: 'threads',
  meta: {
    tools: [
      {
        name: 'threads_list',
        description:
          "List active threads in this project (archived threads are omitted). Use threads_tail to read a thread's event journal (runs, failures, comments). current=true is THIS chat.",
      },
      {
        name: 'threads_history',
        description:
          'Read older conversational messages of a thread before the current window. Defaults to this thread; pass threadId to read another thread in this project. People messages and final answers are returned in thread order; pass beforeSeq to page further back. Use threads_search to find a specific phrase.',
      },
      {
        name: 'threads_search',
        description:
          'Keyword search over thread transcripts. scope=thread (default) searches this thread; scope=org searches every thread in the project, optionally narrowed by threadId. Returns matching snippets with threadId and threadSeq, newest first; pass them to threads_history to read the surrounding messages.',
      },
      {
        name: 'threads_tail',
        description:
          'Last events of a thread (run journal: runId, kind, timestamp, preview). threadId comes from threads_list rows or manager_pulse failedThreads; omit it for this chat. load missing tools via load_tools. limit 1..100, default 20.',
      },
      {
        name: 'threads_wake',
        description:
          'Wake the agent of a thread with a message: idle → a new run starts, active run → delivered when it finishes, parked wait → delivered after the wait resolves. dedupKey makes the enqueue permanently idempotent per thread; group threads are rejected.',
      },
      {
        name: 'threads_inbox',
        description:
          'List the undelivered inbox items of a thread (FIFO): text, origin, targetRunId (items with one steer that run). Omit threadId for this chat; limit 1..100, default 20.',
      },
      {
        name: 'threads_create',
        description:
          'Create a thread you own: chat holds exactly one agent (you), group runs two or more agentIds, issueId binds it to an issue. Returns the thread summary.',
      },
      {
        name: 'threads_update',
        description:
          'Update a thread you are a member of: title, icon/color, policy, issueId (bind or unbind). Returns the thread summary.',
      },
      {
        name: 'threads_delete',
        description:
          'Delete a thread you own permanently, with its run history, attachments and plan.',
      },
      {
        name: 'threads_member_add',
        description:
          'Add an agent to a group thread you are a member of. People membership stays owner-managed; personal threads hold one agent.',
      },
      {
        name: 'threads_member_remove',
        description:
          'Remove an agent from a group thread you are a member of; the last agent cannot be removed.',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createThreadTools({ threads: ctx.ports.threads, resolveScope: () => ctx.scope }),
  }),
});
