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
    'Thread tools: threads (list, tail, inbox), threads_history, threads_search, threads_wake, threads_manage (create, update, delete) and threads_member (add, remove).',
  icon: 'threads',
  meta: {
    tools: [
      {
        name: 'threads',
        description:
          'Inspect threads by action: list active threads, tail a run journal, or read a thread inbox.',
      },
      {
        name: 'threads_history',
        description:
          'Read older conversational messages of this thread or another thread before the current window, paged with beforeSeq.',
      },
      {
        name: 'threads_search',
        description:
          'Full-text search over thread transcripts, scoped to this thread or the whole project.',
      },
      {
        name: 'threads_wake',
        description:
          'Enqueue a message for a thread agent (idle starts a run, busy queues it); group threads are rejected.',
      },
      {
        name: 'threads_manage',
        description:
          'Manage threads by administrative action: create, update and delete (destructive).',
      },
      {
        name: 'threads_member',
        description:
          'Add or remove an agent in a group thread you are a member of by action (add|remove).',
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: createThreadTools({ threads: ctx.ports.threads, resolveScope: () => ctx.scope }),
  }),
});
