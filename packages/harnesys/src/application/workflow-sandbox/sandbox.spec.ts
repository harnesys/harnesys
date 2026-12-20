import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_SANDBOX_LIMITS,
  evaluateExpression,
  evaluateTransform,
  SANDBOX_ERROR_CODES,
  SANDBOX_RUNTIME,
} from './index.ts';

describe('workflow sandbox basics', () => {
  test('evaluates a transform function body over the JSON context', async () => {
    const result = await evaluateTransform(
      `const items = input.items.map((item) => item.score * 2);
       return { items, count: steps.plan.output.count + 1, index, item };`,
      {
        input: { items: [{ score: 1 }, { score: 3 }] },
        steps: { plan: { output: { count: 4 } } },
        item: { id: 'a' },
        index: 2,
      },
    );
    expect(result).toEqual({
      items: [2, 6],
      count: 5,
      index: 2,
      item: { id: 'a' },
    });
  });

  test('exposes context keys as globals and as ctx in expressions', async () => {
    const result = await evaluateExpression(
      `steps.plan.output.verdict === 'ok' && input.count > 0 && ctx['foo-bar'] === 7`,
      {
        input: { count: 3 },
        steps: { plan: { output: { verdict: 'ok' } } },
        'foo-bar': 7,
      },
    );
    expect(result).toBe(true);
  });

  test('expressions can return arrays and objects', async () => {
    expect(await evaluateExpression('[input.a, input.b]', { input: { a: 1, b: 2 } })).toEqual([
      1, 2,
    ]);
    expect(
      await evaluateExpression('({ sum: input.a + input.b })', { input: { a: 1, b: 2 } }),
    ).toEqual({ sum: 3 });
  });

  test('does not mutate the host context and isolates evaluations from each other', async () => {
    const context = { input: { items: [1, 2] } };
    const result = await evaluateTransform(
      `globalThis.leaked = 'yes'; input.items.push(3); return input.items.slice();`,
      context,
    );
    expect(result).toEqual([1, 2, 3]);
    expect(context).toEqual({ input: { items: [1, 2] } });
    expect(await evaluateExpression(`typeof leaked`, {})).toBe('undefined');
    expect(await evaluateTransform(`return input.items.length;`, context)).toBe(2);
  });

  test('exposes runtime metadata and default limits', () => {
    expect(SANDBOX_RUNTIME.engine).toBe('quickjs');
    expect(SANDBOX_RUNTIME.variantPackage).toBe('@jitl/quickjs-singlefile-cjs-release-sync');
    expect(DEFAULT_SANDBOX_LIMITS.timeoutMs).toBeGreaterThan(0);
    expect(DEFAULT_SANDBOX_LIMITS.memoryBytes).toBeGreaterThan(0);
    expect(SANDBOX_ERROR_CODES).toContain('timeout');
    expect(SANDBOX_ERROR_CODES).toContain('memory_limit');
  });
});

describe('deterministic context', () => {
  test('seeded random is reproducible and differs across seeds', async () => {
    const source = `return [random(), Math.random(), random(), random()];`;
    const first = await evaluateTransform(source, {}, { randomSeed: 'audit-1' });
    const second = await evaluateTransform(source, {}, { randomSeed: 'audit-1' });
    const other = await evaluateTransform(source, {}, { randomSeed: 'audit-2' });
    expect(first).toEqual(second);
    expect(first).not.toEqual(other);
    const numbers = first as number[];
    for (const value of numbers) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
    }
    const numbersFromMath = await evaluateTransform(
      `return [Math.random(), Math.random()];`,
      {},
      { randomSeed: 'audit-1' },
    );
    expect(numbersFromMath).toEqual([numbers[0], numbers[1]]);
  });

  test('default seed and clock are stable without options', async () => {
    const source = `return { now, nowIso, date: Date.now(), iso: new Date().toISOString(), r: random() };`;
    const first = await evaluateTransform(source, {});
    const second = await evaluateTransform(source, {});
    expect(first).toEqual(second);
    const record = first as { now: number; nowIso: string; date: number; iso: string; r: number };
    expect(record.now).toBe(0);
    expect(record.nowIso).toBe('1970-01-01T00:00:00.000Z');
    expect(record.date).toBe(0);
    expect(record.iso).toBe('1970-01-01T00:00:00.000Z');
    expect(record.r).toBeGreaterThanOrEqual(0);
    expect(record.r).toBeLessThan(1);
  });

  test('controlled now drives Date in UTC without host clock or timezone', async () => {
    const options = { now: '2026-01-02T03:04:05.000Z' };
    const result = await evaluateTransform(
      `return {
        now,
        nowIso,
        dateNow: Date.now(),
        iso: new Date().toISOString(),
        call: Date(),
        text: new Date().toString(),
        ctorNow: new Date().constructor.now(),
        ctorIsDate: new Date().constructor === Date,
        epoch: new Date(0).toISOString(),
        explicit: new Date(2020, 0, 1).toISOString(),
        parsed: Date.parse('2020-01-01T00:00:00'),
        offset: new Date().getTimezoneOffset(),
        getter: new Date().getUTCFullYear()
      };`,
      {},
      options,
    );
    expect(result).toEqual({
      now: 1767323045000,
      nowIso: '2026-01-02T03:04:05.000Z',
      dateNow: 1767323045000,
      iso: '2026-01-02T03:04:05.000Z',
      call: 'Fri Jan 02 2026 03:04:05 GMT+0000 (Coordinated Universal Time)',
      text: 'Fri Jan 02 2026 03:04:05 GMT+0000 (Coordinated Universal Time)',
      ctorNow: 1767323045000,
      ctorIsDate: true,
      epoch: '1970-01-01T00:00:00.000Z',
      explicit: '2020-01-01T00:00:00.000Z',
      parsed: 1577836800000,
      offset: 0,
      getter: 2026,
    });
    const fromNumber = await evaluateTransform(
      `return { now, iso: nowIso };`,
      {},
      {
        now: 1234567890000,
      },
    );
    expect(fromNumber).toEqual({ now: 1234567890000, iso: '2009-02-13T23:31:30.000Z' });
    const fromDate = await evaluateTransform(`return now;`, {}, { now: new Date(1000) });
    expect(fromDate).toBe(1000);
  });
});
