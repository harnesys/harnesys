import {
  MAP_TOOL_DESCRIPTION,
  WAIT_TOOL_DESCRIPTION,
} from '../../adapters/actions/graph-control.ts';
import { askUser, mapTool, wait } from '../../adapters/actions/index.ts';
import { definePack } from '../../domain/pack.ts';
import type { ProcessJobRegistry } from '../../domain/process-job.ts';
import type { InboxToolPort } from '../../ports/inbox.ts';
import { MY_INBOX_DESCRIPTION, myInboxTool } from './my-inbox.ts';

export interface CoreCapabilityPorts {
  inbox?: InboxToolPort;
  jobs?: ProcessJobRegistry;
}

export const coreCapability = definePack<CoreCapabilityPorts, Record<string, unknown>>({
  name: 'core',
  version: '1.0.0',
  description: 'Host-mandated core tools: ask_user / map / wait / my_inbox',
  icon: 'core',
  meta: {
    tools: [
      {
        name: 'ask_user',
        description:
          'Ask the human a question and wait for their reply. Use for clarifications, choices, or missing information before continuing.',
      },
      {
        name: 'map',
        description: MAP_TOOL_DESCRIPTION,
      },
      {
        name: 'wait',
        description: WAIT_TOOL_DESCRIPTION,
      },
      {
        name: 'my_inbox',
        description: MY_INBOX_DESCRIPTION,
      },
    ],
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: [
      askUser(),
      mapTool(),
      wait(ctx.ports.jobs === undefined ? {} : { jobs: ctx.ports.jobs }),
      ...(ctx.ports.inbox === undefined
        ? []
        : [
            myInboxTool({
              inbox: ctx.ports.inbox,
              resolveScope: () => ctx.scope,
            }),
          ]),
    ],
    instructions:
      'Use map to fan out independent items within this graph; a worker is a text-only model call — it sees only its item and the instruction and cannot call tools, so keep items self-contained and shared context in instruction. ' +
      'Use wait only for a one-time pause (delayMs) or to join work that must continue in this run (a map fan-out result); never park on signals. ' +
      'An incoming message in this thread (a subscription fire, a human reply, a background report) preempts a delayMs pause, but ending the turn is still cheaper than parking. ' +
      'To learn when something happens elsewhere — an issue settling, a webhook, a schedule, a failed run — end the turn and let an automation event subscription (automation_create with config.events, targeted at this thread) or a background report wake you in a new run. ' +
      'Use ask_user only when a real user decision or missing information blocks progress. ' +
      'Use my_inbox at the start of a run to read assignments and mentions; action=list marks items delivered, action=acknowledge marks personal ids as read; shared org notices carry shared=true and are skipped.',
  }),
});
