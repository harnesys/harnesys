import type { MemoryScopeId, PinPort, PinRecord, PinUpsertInput } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import { failureMessage } from './batch.ts';

export interface CreatePinToolsParams {
  port: PinPort;
  resolveScope: () => MemoryScopeId;
}

interface PinEntry {
  key: string;
  text: string;
}

interface PinSetInput {
  key?: string;
  text?: string;
  pins?: PinEntry[];
}

interface PinSetFailure {
  index: number;
  key?: string;
  error: string;
}

interface PinRemoveInput {
  key?: string;
  keys?: string[];
}

interface PinRemoveFailure {
  key: string;
  error: string;
}

interface PinRemoveResult {
  removed: string[];
  not_found: string[];
  failed: PinRemoveFailure[];
}

async function setBatch(
  port: PinPort,
  scopeId: MemoryScopeId,
  pins: PinEntry[],
): Promise<{ records: PinRecord[]; failed: PinSetFailure[] }> {
  if (pins.length === 0) {
    throw new Error('pins is empty');
  }
  const records: PinRecord[] = [];
  const failed: PinSetFailure[] = [];
  for (const [index, pin] of pins.entries()) {
    try {
      const input: PinUpsertInput = { key: pin.key, text: pin.text, source: 'agent' };
      records.push(await port.upsert(scopeId, input));
    } catch (error) {
      failed.push({ index, key: pin.key, error: failureMessage(error) });
    }
  }
  return { records, failed };
}

async function removeBatch(
  port: PinPort,
  scopeId: MemoryScopeId,
  targets: string[],
): Promise<PinRemoveResult> {
  if (targets.length === 0) {
    throw new Error('keys is empty');
  }
  const removed: string[] = [];
  const not_found: string[] = [];
  const failed: PinRemoveFailure[] = [];
  for (const key of targets) {
    try {
      if (await port.remove(scopeId, key)) {
        removed.push(key);
      } else {
        not_found.push(key);
      }
    } catch (error) {
      failed.push({ key, error: failureMessage(error) });
    }
  }
  return { removed, not_found, failed };
}

export function createPinTools(params: CreatePinToolsParams): ToolDefinition[] {
  const { port, resolveScope } = params;
  return [
    tool('pin_set', {
      group: 'memory',
      description:
        'Upsert pins that stay visible in the agent window: one key/text pair or a pins batch — prefer one call over repeated calls.',
      input: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Stable pin key' },
          text: { type: 'string', description: 'Pin body text' },
          pins: {
            type: 'array',
            description: 'Batch of pins to upsert in one call',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                text: { type: 'string' },
              },
              required: ['key', 'text'],
            },
          },
        },
        additionalProperties: false,
      },
      sideEffect: 'write',
      async execute(input) {
        const parsed = input as PinSetInput;
        const scopeId = resolveScope();
        if (parsed.pins !== undefined) {
          if (parsed.key !== undefined || parsed.text !== undefined) {
            throw new Error('Provide either key/text or pins, not both');
          }
          return setBatch(port, scopeId, parsed.pins);
        }
        if (parsed.key === undefined || parsed.text === undefined) {
          throw new Error('Provide key and text, or a pins array');
        }
        return await port.upsert(scopeId, {
          key: parsed.key,
          text: parsed.text,
          source: 'agent',
        });
      },
    }),
    tool('pin_remove', {
      group: 'memory',
      description:
        'Remove pins by key: one key or a keys batch — prefer one call over repeated calls. ' +
        'Reports removed keys, not_found keys, and per-key failures.',
      input: {
        type: 'object',
        properties: {
          key: { type: 'string', description: 'Pin key to remove' },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: 'Batch of pin keys to remove in one call',
          },
        },
        additionalProperties: false,
      },
      sideEffect: 'write',
      async execute(input) {
        const parsed = input as PinRemoveInput;
        const scopeId = resolveScope();
        if (parsed.keys !== undefined) {
          if (parsed.key !== undefined) {
            throw new Error('Provide either key or keys, not both');
          }
          return removeBatch(port, scopeId, parsed.keys);
        }
        if (parsed.key === undefined) {
          throw new Error('Provide a key, or a keys array');
        }
        return removeBatch(port, scopeId, [parsed.key]);
      },
    }),
    tool('pin_list', {
      group: 'memory',
      description: 'List all pins for this agent scope',
      input: { type: 'object', properties: {}, additionalProperties: false },
      sideEffect: 'read',
      async execute() {
        return await port.list(resolveScope());
      },
    }),
  ];
}
