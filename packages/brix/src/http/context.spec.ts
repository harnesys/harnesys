import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import {
  createRequestContext,
  createTraceId,
  getContextValue,
  getRequestContext,
  getRequestLogContext,
  getTraceId,
  runWithRequestContext,
  setContextValue,
  setRequestContextActor,
  TRACE_ID_KEY,
} from './context';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function source(vars: Record<string, unknown>, header?: string) {
  return {
    get: (key: string) => vars[key],
    req: { header: (name: string) => (name === 'x-request-id' ? header : undefined) },
  };
}

function storeOf(vars: Record<string, unknown>) {
  return {
    get: (key: string) => vars[key],
    set: (key: string, value: unknown) => {
      vars[key] = value;
    },
  };
}

describe('getTraceId', () => {
  test('prefers the generated id stored on the context', () => {
    expect(getTraceId(source({ [TRACE_ID_KEY]: 'stored' }, 'client'))).toBe('stored');
  });

  test('falls back to the x-request-id header when nothing is stored', () => {
    expect(getTraceId(source({}, 'client'))).toBe('client');
  });

  test('returns undefined when neither the context nor the header carries an id', () => {
    expect(getTraceId(source({}))).toBeUndefined();
  });

  test('ignores an invalid x-request-id header fallback', () => {
    expect(getTraceId(source({}, 'bad\ninjected'))).toBeUndefined();
  });
});

describe('createTraceId', () => {
  test('keeps valid incoming header values', () => {
    expect(createTraceId('abc')).toBe('abc');
    expect(createTraceId('t-1')).toBe('t-1');
    expect(createTraceId('req_123.abc-XYZ')).toBe('req_123.abc-XYZ');
    const uuid = '550e8400-e29b-41d4-a716-446655440000';
    expect(createTraceId(uuid)).toBe(uuid);
    expect(createTraceId('a'.repeat(128))).toBe('a'.repeat(128));
  });

  test('generates a fresh id when the header is missing', () => {
    const first = createTraceId(undefined);
    expect(first).toMatch(UUID_RE);
    expect(createTraceId(undefined)).not.toBe(first);
  });

  test('replaces invalid, control-char, or overlong headers with a fresh UUID', () => {
    for (const invalid of [
      '',
      'line1\nline2',
      'line1\r\nFAKE',
      'ctrl\x00char',
      'with space',
      'bad/slash',
      'a'.repeat(129),
    ]) {
      const generated = createTraceId(invalid);
      expect(generated).toMatch(UUID_RE);
      expect(generated).not.toBe(invalid);
    }
  });
});

describe('request context', () => {
  test('binds the context inside the callback and restores the outer one', () => {
    const request = new Request('http://localhost/api/items');
    expect(getRequestContext()).toBeUndefined();

    const seen = runWithRequestContext(
      createRequestContext(request, storeOf({ traceId: 't1' })),
      () => {
        const nested = runWithRequestContext(
          createRequestContext(request, storeOf({ traceId: 't2' })),
          () => getContextValue<string>('traceId'),
        );
        return { outer: getContextValue<string>('traceId'), nested };
      },
    );

    expect(seen).toEqual({ outer: 't1', nested: 't2' });
    expect(getRequestContext()).toBeUndefined();
  });

  test('getContextValue reads and setContextValue writes through the store', () => {
    const vars: Record<string, unknown> = {};
    runWithRequestContext(
      createRequestContext(new Request('http://localhost'), storeOf(vars)),
      () => {
        setContextValue<string>('orgId', 'org-1');
        expect(getContextValue<string>('orgId')).toBe('org-1');
        expect(vars.orgId).toBe('org-1');
      },
    );
  });

  test('persists across awaited async boundaries', async () => {
    const ctx = createRequestContext(
      new Request('http://localhost'),
      storeOf({ [TRACE_ID_KEY]: 't3' }),
    );

    const seen = await runWithRequestContext(ctx, async () => {
      await Promise.resolve();
      return getContextValue<string>(TRACE_ID_KEY);
    });

    expect(seen).toBe('t3');
  });

  test('setContextValue throws outside of a request context', () => {
    expect(() => setContextValue<string>('orgId', 'org-1')).toThrow('outside of a request context');
  });

  test('setRequestContextActor binds userId and orgId and safely no-ops outside context', () => {
    expect(() => setRequestContextActor({ userId: 'u-0', orgId: 'o-0' })).not.toThrow();
    expect(getRequestLogContext()).toEqual({});

    const vars: Record<string, unknown> = { [TRACE_ID_KEY]: 't-actor' };
    runWithRequestContext(
      createRequestContext(new Request('http://localhost'), storeOf(vars)),
      () => {
        setRequestContextActor({ userId: 'u-1', orgId: 'o-1' });
        expect(getRequestLogContext()).toEqual({
          traceId: 't-actor',
          userId: 'u-1',
          orgId: 'o-1',
        });
      },
    );
  });
});
