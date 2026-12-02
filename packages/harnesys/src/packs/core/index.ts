import {
  MAP_TOOL_DESCRIPTION,
  WAIT_TOOL_DESCRIPTION,
} from '../../adapters/actions/graph-control.ts';
import { askUser, mapTool, wait } from '../../adapters/actions/index.ts';
import { definePack } from '../../domain/pack.ts';
export const coreCapability = definePack<Record<string, unknown>, Record<string, unknown>>({
  name: 'core',
  version: '1.0.0',
  description: 'Host-mandated core tools: ask_user / map / wait',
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
    ],
    skills: [],
    hasSettings: false,
  },
  create: () => ({
    tools: [askUser(), mapTool(), wait()],
    notes: () => [
      {
        tag: 'core-tools',
        text:
          'Use map to fan out independent items within this graph; a worker is a text-only model call — it sees only its item and the instruction and cannot call tools, so keep items self-contained and shared context in instruction. ' +
          "Use wait only for a one-time pause or to join work that must continue in this run (a map fan-out result, another run's issue execution) — never for an agents_spawn child: its settle report enters this thread as a steering message and a parked run holds that report until the wait resolves. " +
          'To learn when something happens elsewhere, end the turn: subscriptions and background reports wake you in a new run. ' +
          'Use ask_user only when a real user decision or missing information blocks progress.',
      },
    ],
  }),
});
