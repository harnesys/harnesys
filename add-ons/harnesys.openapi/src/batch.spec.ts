import { describe, expect, test } from 'bun:test';
import { AddonError } from '@harnesys/sdk';
import {
  errorText,
  parseCallEntries,
  parseOperationList,
  runBatch,
  shapeBatchResponses,
  stopOnErrorOf,
} from './batch.ts';
import type { ResponseShape, ShapingContext } from './shape.ts';
import type { HttpResponse } from './types.ts';

interface WriteCall {
  path: string;
  data: string;
  append?: boolean;
}

function fakeShapeCtx(): { ctx: ShapingContext; writes: WriteCall[] } {
  const writes: WriteCall[] = [];
  const ctx: ShapingContext = {
    meta: { threadId: 't1' },
    files: {
      locate: async () => ({ path: '/host/threads/t1' }),
      write: async (params: WriteCall) => {
        writes.push(params);
        return { path: params.path, size: params.data.length };
      },
    },
  };
  return { ctx, writes };
}

function response(status: number, body: string | null): HttpResponse {
  return { status, headers: { 'content-type': 'application/json' }, body };
}

describe('runBatch', () => {
  test('continues after failures and keeps original indexes', async () => {
    const outcome = await runBatch(
      ['a', 'b', 'c'],
      { stopOnError: false },
      (id) => id,
      async (id) => {
        if (id === 'b') {
          throw new AddonError('not_found', { detail: 'gone' });
        }
        return id.toUpperCase();
      },
    );
    expect(outcome.total).toBe(3);
    expect(outcome.done).toBe(2);
    expect(outcome.skipped).toBe(0);
    expect(outcome.ok).toEqual(['A', 'C']);
    expect(outcome.failed).toEqual([{ index: 1, operation: 'b', error: 'not_found: gone' }]);
  });

  test('stopOnError halts after the first failure and counts the rest as skipped', async () => {
    const applied: string[] = [];
    const outcome = await runBatch(
      ['a', 'b', 'c', 'd'],
      { stopOnError: true },
      (id) => id,
      async (id) => {
        applied.push(id);
        if (id === 'a') {
          throw new Error('boom');
        }
        return id;
      },
    );
    expect(applied).toEqual(['a']);
    expect(outcome.ok).toEqual([]);
    expect(outcome.failed).toEqual([{ index: 0, operation: 'a', error: 'boom' }]);
    expect(outcome.skipped).toBe(3);
  });
});

describe('parseCallEntries', () => {
  test('returns null in single-call mode', () => {
    expect(parseCallEntries({ project: 'p', operation: 'op' })).toBeNull();
  });

  test('parses entries and rejects mixing single and batch fields', () => {
    const entries = parseCallEntries({
      project: 'p',
      calls: [{ operation: 'a', params: { id: 1 } }, { operation: 'b' }],
    });
    expect(entries).toHaveLength(2);
    expect(entries?.[0]?.operation).toBe('a');
    expect(entries?.[0]?.input.params).toEqual({ id: 1 });
    expect(() => parseCallEntries({ project: 'p', operation: 'a', calls: [] })).toThrow(
      'pass either operation (single call) or calls (batch), not both',
    );
  });

  test('rejects empty lists, oversized batches and entries without operation', () => {
    expect(() => parseCallEntries({ project: 'p', calls: [] })).toThrow('calls is empty');
    const tooMany = Array.from({ length: 21 }, (_, i) => ({ operation: `op${i}` }));
    expect(() => parseCallEntries({ project: 'p', calls: tooMany })).toThrow(
      'calls accepts at most 20 entries',
    );
    expect(() => parseCallEntries({ project: 'p', calls: [{ params: {} }] })).toThrow(
      'calls[0] requires a non-empty operation',
    );
    expect(() => parseCallEntries({ project: 'p', calls: 'oops' })).toThrow(
      'calls must be an array of entries',
    );
  });
});

describe('parseOperationList', () => {
  test('returns strings and rejects non-string items', () => {
    expect(parseOperationList({ operations: ['a', 'b'] }, 'operations', 100)).toEqual(['a', 'b']);
    expect(parseOperationList({ operation: 'a' }, 'operations', 100)).toBeNull();
    expect(() => parseOperationList({ operations: ['a', 2] }, 'operations', 100)).toThrow(
      'operations[1] must be a non-empty operation id',
    );
    expect(() =>
      parseOperationList({ operation: 'x', operations: ['a'] }, 'operations', 100),
    ).toThrow('not both');
  });
});

describe('shapeBatchResponses', () => {
  test('inline mode returns per-entry single-call responses with index', async () => {
    const { ctx } = fakeShapeCtx();
    const ok = await shapeBatchResponses(
      ctx,
      [
        { index: 0, operation: 'list_a', response: response(200, '{"items":[{"id":1,"x":9}]}') },
        { index: 1, operation: 'get_b', response: response(404, null) },
      ],
      null,
      4096,
    );
    expect(ok[0]).toMatchObject({ index: 0, operation: 'list_a', status: 200 });
    expect(ok[1]).toMatchObject({ index: 1, operation: 'get_b', status: 404 });
  });

  test('saveToFile writes one aggregated file with per-entry digests', async () => {
    const { ctx, writes } = fakeShapeCtx();
    const shape: ResponseShape = { fields: ['id'], saveToFile: true, previewLimit: 1 };
    const ok = (await shapeBatchResponses(
      ctx,
      [
        {
          index: 0,
          operation: 'list_a',
          response: response(200, '{"items":[{"id":1,"x":9},{"id":2}]}'),
        },
        { index: 1, operation: 'get_b', response: response(200, '{"items":[{"id":3}]}') },
      ],
      shape,
      4096,
    )) as Array<Record<string, unknown>>;
    expect(writes).toHaveLength(1);
    expect(writes[0]?.path).toContain('tool-outputs/list_a-batch-');
    const doc = JSON.parse(Buffer.from(writes[0]?.data ?? '', 'base64').toString('utf8'));
    expect(doc.map((entry: { operation: string }) => entry.operation)).toEqual(['list_a', 'get_b']);
    expect(ok[0]).toMatchObject({ savedTo: writes[0]?.path, records: 2, recordsAt: 'items' });
    expect(ok[0]?.preview).toEqual([{ id: 1 }]);
    expect(ok[1]?.preview).toEqual([{ id: 3 }]);
  });
});

describe('errorText', () => {
  test('prefixes AddonError with its reason', () => {
    expect(errorText(new AddonError('permission_denied', { detail: 'no grant' }))).toBe(
      'permission_denied: no grant',
    );
    expect(errorText(new AddonError('conflict'))).toBe('conflict: conflict');
    expect(errorText('plain')).toBe('plain');
  });
});

test('stopOnErrorOf defaults to false', () => {
  expect(stopOnErrorOf({})).toBe(false);
  expect(stopOnErrorOf({ stopOnError: true })).toBe(true);
});
