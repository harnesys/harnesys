import { DEFAULT_MEMORY_POLICY } from '@harnesys/contracts';
import { contextNoteProvider } from '../../application/llm-notes.ts';
import { DEFAULT_PIN_MAX_ITEMS } from '../../constants.ts';
import { definePack } from '../../domain/pack.ts';
import type { PinPort } from '../../ports/memory.ts';
import { createPinTools } from './create-pin-tools.ts';
import { memoryScopeOf } from './memory-scope.ts';
export interface PinMemoryPorts {
  pin: PinPort;
}
export const pinMemoryCapability = definePack<PinMemoryPorts, Record<string, unknown>>({
  name: 'pin-memory',
  version: '1.0.0',
  description: 'Pinned rules visible to the agent: pin with action set / remove / list',
  icon: 'memory-pin',
  specSchema: {
    type: 'object',
    properties: {
      store: { type: 'string', enum: ['kv-pin'], default: 'kv-pin' },
      maxItems: { type: 'number', default: DEFAULT_PIN_MAX_ITEMS },
    },
  },
  meta: {
    tools: [
      {
        name: 'pin',
        description:
          'Manage pins that stay visible in the agent window by action: set upserts pins (single or pins batch), remove deletes by key (single or keys batch), list lists pins for this agent scope',
      },
    ],
    skills: [],
    hasSettings: true,
  },
  create: (ctx) => ({
    tools: createPinTools({ port: ctx.ports.pin, resolveScope: memoryScopeOf(() => ctx.scope) }),
    instructions:
      'Use pins only for durable workspace rules that should remain visible across future runs. Do not store secrets or temporary task details.',
    notes: [
      contextNoteProvider('memory_pin', async () => {
        if (ctx.policy?.read === false) {
          return [];
        }
        const raw = ctx.policy?.pinBudgetTokens;
        const budgetTokens = typeof raw === 'number' ? raw : DEFAULT_MEMORY_POLICY.pinBudgetTokens;
        const text = await ctx.ports.pin.projectForWindow(
          memoryScopeOf(() => ctx.scope)(),
          budgetTokens,
        );
        return text === '' ? [] : [{ tag: 'memory-pin', text }];
      }),
    ],
  }),
});
