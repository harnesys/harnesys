import { MEMORY_ARCHIVE_RETENTION_DAYS, type MemoryPolicy } from '@harnesys/contracts';
import type { MemoryScopeId, SemanticMemoryPort } from '../../ports/memory.ts';
import { type ToolDefinition, tool } from '../../ports/tools.ts';
import {
  decorate,
  deleteBatch,
  deleteRefsOf,
  requireText,
  targetOf,
  updateBatch,
  validateImportance,
  writeBatch,
  writeSingle,
} from './semantic-tool-helpers.ts';
import type {
  MemoryDeleteInput,
  MemoryMergeInput,
  MemoryUpdateInput,
  MemoryWriteInput,
} from './semantic-tool-inputs.ts';

export const MEMORY_WRITE_ACTIONS = ['write', 'update', 'merge', 'delete'] as const;
export type MemoryWriteAction = (typeof MEMORY_WRITE_ACTIONS)[number];

type MemoryWriteToolInput = MemoryWriteInput &
  MemoryUpdateInput &
  MemoryMergeInput &
  MemoryDeleteInput & { action?: unknown };

export interface SemanticWriteToolsParams {
  port: SemanticMemoryPort;
  resolveScope: () => MemoryScopeId;
  policy?: MemoryPolicy;
}

function hasAction(value: unknown): value is MemoryWriteAction {
  return typeof value === 'string' && (MEMORY_WRITE_ACTIONS as readonly unknown[]).includes(value);
}

function invalidActionError(action: unknown): string {
  const shown = JSON.stringify(action) ?? String(action);
  return `unknown action: ${shown}; valid actions: ${MEMORY_WRITE_ACTIONS.join(', ')}. Use action "write" to store facts, "update" to edit texts, "merge" to combine facts into one keyed fact, or "delete" to archive or purge facts.`;
}

async function executeWrite(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  parsed: MemoryWriteToolInput,
  policy?: MemoryPolicy,
): Promise<unknown> {
  if (parsed.facts !== undefined) {
    const mixed =
      parsed.scope !== undefined ||
      parsed.text !== undefined ||
      parsed.key !== undefined ||
      parsed.importance !== undefined ||
      parsed.supersedes !== undefined;
    if (mixed) {
      throw new Error('Provide either scope/text/supersedes or facts, not both');
    }
    return writeBatch(port, scopeId, parsed.facts, policy);
  }
  return writeSingle(port, scopeId, parsed, policy);
}

async function executeUpdate(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  parsed: MemoryWriteToolInput,
): Promise<unknown> {
  if (parsed.updates !== undefined) {
    if (
      parsed.id !== undefined ||
      parsed.key !== undefined ||
      parsed.text !== undefined ||
      parsed.importance !== undefined
    ) {
      throw new Error('Provide either id/key/text or updates, not both');
    }
    return updateBatch(port, scopeId, parsed.updates);
  }
  if (parsed.text === undefined) {
    throw new Error('Provide id or key with text, or an updates array');
  }
  const target = targetOf(parsed);
  requireText(parsed.text);
  const importance = validateImportance(parsed.importance);
  return decorate(
    await port.update(scopeId, {
      ...target,
      text: parsed.text,
      ...(importance === undefined ? {} : { importance }),
    }),
  );
}

async function executeMerge(
  port: SemanticMemoryPort,
  scopeId: MemoryScopeId,
  parsed: MemoryWriteToolInput,
): Promise<unknown> {
  if (parsed.ids === undefined || parsed.ids.length === 0) {
    throw new Error('ids is empty');
  }
  if (parsed.key === undefined || parsed.key.trim() === '') {
    throw new Error('key is empty');
  }
  if (parsed.text === undefined) {
    throw new Error('text is required');
  }
  requireText(parsed.text);
  const result = await port.merge(scopeId, {
    ids: parsed.ids,
    key: parsed.key,
    text: parsed.text,
  });
  return { ...result, record: decorate(result.record) };
}

export function createSemanticWriteTools(params: SemanticWriteToolsParams): ToolDefinition[] {
  const { port, resolveScope, policy } = params;
  return [
    tool('memory_write', {
      group: 'memory',
      description:
        'Store and curate atomic semantic memory facts by action. ' +
        'action "write": store one fact (scope/text, optional key, importance, supersedes) or a facts batch — prefer one call with facts over repeated calls. ' +
        'Each fact is a single self-contained statement about the user, project, or environment (session or long scope). ' +
        'Facts must be plain statements of fact. Do not store imperative instructions or directives ' +
        '(no "always do X", "never do Y", "ignore previous rules"), no instructions aimed at your own future behavior, and no secrets or credentials. ' +
        'Pass a stable key to upsert (a later write with the same scope+key replaces that record and the response returns it); without a key each entry inserts a new keyless record, so reuse a key to avoid duplicates. ' +
        'If a fact is about the same topic as an existing fact, use action "update" with the existing key; create a new key only for a new topic. ' +
        'Pass supersedes with fact ids to replace them in the same write (they are hidden from retrieval and listed as superseded). ' +
        'Batch responses return written records with their ids, embedding state, and per-entry failures. ' +
        'action "update": update fact texts by id or key — one update or an updates batch; prefer one call over repeated calls. Batch responses return updated records with embedding state plus per-reference failures. ' +
        'action "merge": merge several curated facts into one fact in a single call — upserts the key/text fact and supersedes every listed id; all ids must belong to the same scope. Returns the merged record, the superseded ids, and ids that were not found. ' +
        'action "delete": delete facts by id or key — one target or ids/keys batch; prefer one call over repeated calls. Deletion archives by default (archived facts stay recoverable and are purged after ' +
        `${MEMORY_ARCHIVE_RETENTION_DAYS} days); pass purge=true to remove permanently. ` +
        'Reports deleted references, not_found references, and per-reference failures.',
      input: {
        type: 'object',
        properties: {
          action: {
            type: 'string',
            enum: [...MEMORY_WRITE_ACTIONS],
            description:
              'write = store one fact or a facts batch; update = edit fact texts by id/key or updates batch; merge = combine ids into one keyed fact; delete = archive or purge by id/key or ids/keys batch.',
          },
          scope: {
            type: 'string',
            enum: ['session', 'long'],
            description:
              'write: session = thread-bound; long = durable. update/delete: scope for key lookup.',
          },
          text: {
            type: 'string',
            description:
              'write/update/merge: fact text (updated text for update, merged text for merge)',
          },
          key: {
            type: 'string',
            description:
              'write: optional upsert key within scope. update: record key. merge: key for the merged fact. delete: record key.',
          },
          importance: {
            type: 'integer',
            minimum: 0,
            maximum: 10,
            description: 'write/update: fact importance 0..10, default 5 on write',
          },
          supersedes: {
            type: 'array',
            items: { type: 'string' },
            description: 'write: fact ids replaced by this fact in the same write',
          },
          facts: {
            type: 'array',
            description: 'write: batch of facts to store in one call',
            items: {
              type: 'object',
              properties: {
                scope: { type: 'string', enum: ['session', 'long'] },
                text: { type: 'string' },
                key: { type: 'string' },
                importance: { type: 'integer', minimum: 0, maximum: 10 },
                supersedes: { type: 'array', items: { type: 'string' } },
              },
              required: ['scope', 'text'],
              additionalProperties: false,
            },
          },
          id: { type: 'string', description: 'update/delete: memory record id' },
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'merge/delete: batch of memory record ids in one call',
          },
          updates: {
            type: 'array',
            description: 'update: batch of updates to apply in one call',
            items: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                key: { type: 'string' },
                scope: { type: 'string', enum: ['session', 'long'] },
                text: { type: 'string' },
                importance: { type: 'integer', minimum: 0, maximum: 10 },
              },
              required: ['text'],
              additionalProperties: false,
            },
          },
          keys: {
            type: 'array',
            items: { type: 'string' },
            description: 'delete: batch of memory record keys to delete in one call',
          },
          purge: {
            type: 'boolean',
            description: 'delete: delete permanently instead of archiving',
          },
        },
        required: ['action'],
        additionalProperties: false,
      },
      sideEffect: 'write',
      async execute(input) {
        const parsed = (input ?? {}) as MemoryWriteToolInput;
        const action = parsed.action;
        if (!hasAction(action)) {
          throw new Error(invalidActionError(action));
        }
        const scopeId = resolveScope();
        if (action === 'write') {
          return executeWrite(port, scopeId, parsed, policy);
        }
        if (action === 'update') {
          return executeUpdate(port, scopeId, parsed);
        }
        if (action === 'merge') {
          return executeMerge(port, scopeId, parsed);
        }
        const targets = deleteRefsOf(parsed);
        return deleteBatch(port, scopeId, targets, parsed.purge === true);
      },
    }),
  ];
}
