import { DEFAULT_PIN_MAX_ITEMS } from '../../constants.ts';
import type { MemoryScopeId, PinPort, PinRecord, PinUpsertInput } from '../../ports/memory.ts';
import { type SideEffect, type ToolDefinition, tool } from '../../ports/tools.ts';
import { failureMessage } from './batch.ts';

export const PIN_ACTIONS = ['set', 'remove', 'list'] as const;
export type PinAction = (typeof PIN_ACTIONS)[number];

export interface CreatePinToolsParams {
  port: PinPort;
  resolveScope: () => MemoryScopeId;
  maxItems?: number;
}

interface PinEntry {
  key: string;
  text: string;
}

interface PinToolInput {
  action?: unknown;
  key?: string;
  text?: string;
  pins?: PinEntry[];
  keys?: string[];
  query?: string;
  limit?: number;
  offset?: number;
}

interface PinSetFailure {
  index: number;
  key?: string;
  error: string;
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

function hasAction(value: unknown): value is PinAction {
  return typeof value === 'string' && (PIN_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${PIN_ACTIONS.join(', ')}. Use action "set" to upsert pins, "remove" to delete pins by key, or "list" to inspect pins.`;
}

function sideEffectForAction(action: unknown): SideEffect {
  return action === 'list' ? 'read' : 'write';
}

function resolveMaxItems(value: number | undefined): number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 1
    ? Math.floor(value)
    : DEFAULT_PIN_MAX_ITEMS;
}

function pinLimitError(maxItems: number): Error {
  return new Error(
    `pin limit reached: at most ${maxItems} pins for this agent; remove a pin before adding a new key`,
  );
}

async function setBatch(
  port: PinPort,
  scopeId: MemoryScopeId,
  pins: PinEntry[],
  maxItems: number,
): Promise<{ records: PinRecord[]; failed: PinSetFailure[] }> {
  if (pins.length === 0) {
    throw new Error('pins is empty');
  }
  const existing = new Set((await port.list(scopeId)).map((pin) => pin.key));
  const records: PinRecord[] = [];
  const failed: PinSetFailure[] = [];
  for (const [index, pin] of pins.entries()) {
    try {
      const isNew = !existing.has(pin.key);
      if (isNew && existing.size >= maxItems) {
        throw pinLimitError(maxItems);
      }
      const input: PinUpsertInput = { key: pin.key, text: pin.text, source: 'agent' };
      records.push(await port.upsert(scopeId, input));
      if (isNew) {
        existing.add(pin.key);
      }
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

async function executeSet(
  port: PinPort,
  scopeId: MemoryScopeId,
  parsed: PinToolInput,
  maxItems: number,
): Promise<unknown> {
  if (parsed.pins !== undefined) {
    if (parsed.key !== undefined || parsed.text !== undefined) {
      throw new Error('Provide either key/text or pins, not both');
    }
    return setBatch(port, scopeId, parsed.pins, maxItems);
  }
  if (parsed.key === undefined || parsed.text === undefined) {
    throw new Error('Provide key and text, or a pins array');
  }
  const existing = await port.list(scopeId);
  if (!existing.some((pin) => pin.key === parsed.key) && existing.length >= maxItems) {
    throw pinLimitError(maxItems);
  }
  return await port.upsert(scopeId, {
    key: parsed.key,
    text: parsed.text,
    source: 'agent',
  });
}

async function executeRemove(
  port: PinPort,
  scopeId: MemoryScopeId,
  parsed: PinToolInput,
): Promise<unknown> {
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
}

async function executeList(
  port: PinPort,
  scopeId: MemoryScopeId,
  parsed: PinToolInput,
): Promise<unknown> {
  const all = await port.list(scopeId);
  if (parsed.query === undefined && parsed.limit === undefined && parsed.offset === undefined) {
    return all;
  }
  const needle = parsed.query?.toLowerCase();
  const matched =
    needle === undefined
      ? [...all]
      : all.filter(
          (pin) =>
            pin.key.toLowerCase().includes(needle) || pin.text.toLowerCase().includes(needle),
        );
  matched.sort((a, b) => {
    if (a.key < b.key) {
      return -1;
    }
    if (a.key > b.key) {
      return 1;
    }
    return 0;
  });
  const limit = parsed.limit ?? 100;
  const offset = parsed.offset ?? 0;
  const items = matched.slice(offset, offset + limit);
  return {
    items,
    count: items.length,
    total: matched.length,
    offset,
    limit,
    ...(offset + items.length < matched.length ? { nextOffset: offset + items.length } : {}),
  };
}

export function createPinTools(params: CreatePinToolsParams): ToolDefinition[] {
  const { port, resolveScope } = params;
  const maxItems = resolveMaxItems(params.maxItems);
  return [
    tool('pin', {
      group: 'memory',
      description:
        'Manage pins that stay visible in the agent window by action. ' +
        'action "set" upserts pins: one key/text pair or a pins batch — prefer one call over repeated calls. ' +
        'At most ' +
        String(maxItems) +
        ' pins are allowed per agent; updating an existing key is always allowed, adding a new key at the limit fails. ' +
        'action "remove" removes pins by key: one key or a keys batch — prefer one call over repeated calls; reports removed keys, not_found keys, and per-key failures. ' +
        'action "list" lists pins for this agent scope. Without query, limit or offset it returns the raw pin array (backward compatible). ' +
        'Pass any of query, limit or offset to get a paginated envelope { items, count, total, offset, limit, nextOffset? }: ' +
        'query filters case-insensitively over key and text, results are sorted by key, limit defaults to 100 (1..200), offset defaults to 0; ' +
        'total is the number of matching pins and nextOffset is present when more match. ' +
        '"set" and "remove" are writes; "list" is a read.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...PIN_ACTIONS],
            description:
              'set = upsert pins (key/text or pins batch); remove = delete pins (key or keys batch); list = list pins for this scope.',
          },
          key: { type: 'string', description: 'set: stable pin key. remove: pin key to remove.' },
          text: { type: 'string', description: 'set: pin body text' },
          pins: {
            type: 'array',
            description: 'set: batch of pins to upsert in one call',
            items: {
              type: 'object',
              properties: {
                key: { type: 'string' },
                text: { type: 'string' },
              },
              required: ['key', 'text'],
            },
          },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: 'remove: batch of pin keys to remove in one call',
          },
          query: {
            type: 'string',
            description: 'list: case-insensitive substring filter over pin key and text',
          },
          limit: {
            type: 'integer',
            minimum: 1,
            maximum: 200,
            description: 'list: maximum pins to return (default 100, max 200)',
          },
          offset: {
            type: 'integer',
            minimum: 0,
            description: 'list: number of matching pins to skip (default 0)',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      sideEffect: 'write',
      sideEffectFor: (input) => sideEffectForAction((input as PinToolInput | undefined)?.action),
      async execute(input) {
        const parsed = (input ?? {}) as PinToolInput;
        const action = parsed.action;
        if (!hasAction(action)) {
          throw new Error(invalidActionError(action));
        }
        const scopeId = resolveScope();
        if (action === 'set') {
          return executeSet(port, scopeId, parsed, maxItems);
        }
        if (action === 'remove') {
          return executeRemove(port, scopeId, parsed);
        }
        return executeList(port, scopeId, parsed);
      },
    }),
  ];
}
