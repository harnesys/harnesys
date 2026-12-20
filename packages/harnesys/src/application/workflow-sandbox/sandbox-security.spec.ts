import { describe, expect, test } from 'bun:test';
import {
  evaluateExpression,
  evaluateTransform,
  isSandboxError,
  SandboxError,
  type SandboxErrorCode,
} from './index.ts';

async function expectCode(
  promise: Promise<unknown>,
  code: SandboxErrorCode,
): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    expect(isSandboxError(error)).toBe(true);
    const sandboxError = error as SandboxError;
    expect(sandboxError.code).toBe(code);
    return sandboxError;
  }
  throw new Error(`Expected SandboxError with code ${code}`);
}

describe('sandbox escapes', () => {
  test('host globals and loaders are absent', async () => {
    const names = [
      'process',
      'Bun',
      'Deno',
      'require',
      'module',
      'exports',
      'global',
      'fetch',
      'XMLHttpRequest',
      'WebAssembly',
      'os',
      'std',
      'scriptArgs',
      'print',
      'readFile',
      'readline',
      'writeFile',
      'loadScript',
      'gc',
      'navigator',
      'setTimeout',
      'setInterval',
      'queueMicrotask',
      'structuredClone',
      'eval',
      'Function',
    ];
    const result = await evaluateTransform(
      `const found = {};
       for (const name of ${JSON.stringify(names)}) {
         found[name] = typeof globalThis[name];
       }
       return found;`,
      {},
    );
    const record = result as Record<string, string>;
    for (const name of names) {
      expect(record[name]).toBe('undefined');
    }
  });

  test('direct access to process, require, fetch and Bun fails inside the sandbox', async () => {
    for (const source of [
      `return process.env;`,
      `return require('node:fs');`,
      `return Bun.file('/etc/passwd');`,
      `return fetch('https://example.com');`,
      `return globalThis.process.env;`,
    ]) {
      await expectCode(evaluateTransform(source, {}), 'runtime_error');
    }
  });

  test('static import is rejected and dynamic import cannot reach the host', async () => {
    await expectCode(evaluateTransform(`import fs from 'node:fs'; return fs;`, {}), 'syntax_error');
    await expectCode(evaluateTransform(`return import('node:fs');`, {}), 'invalid_output');
    const dynamic = await evaluateTransform(
      `const promise = import('node:fs');
       return { isPromise: typeof promise.then === 'function', resolved: typeof promise.fs };`,
      {},
    );
    expect(dynamic).toEqual({ isPromise: true, resolved: 'undefined' });
  });

  test('eval and Function constructors are neutralized', async () => {
    expect(await evaluateExpression(`typeof eval`, {})).toBe('undefined');
    expect(await evaluateExpression(`typeof Function`, {})).toBe('undefined');
    expect(await evaluateExpression(`typeof (function () {}).constructor`, {})).toBe('undefined');
    const result = await evaluateTransform(
      `return {
        eval: typeof eval,
        fn: typeof Function,
        fnCtor: typeof (function () {}).constructor,
        genCtor: typeof (function* () {}).constructor,
        asyncCtor: typeof (async function () {}).constructor,
        globalCtor: typeof globalThis.constructor.constructor,
        objCtor: typeof ({}).constructor.constructor
      };`,
      {},
    );
    expect(result).toEqual({
      eval: 'undefined',
      fn: 'undefined',
      fnCtor: 'undefined',
      genCtor: 'undefined',
      asyncCtor: 'undefined',
      globalCtor: 'undefined',
      objCtor: 'undefined',
    });
    for (const source of [
      `return eval('1 + 1');`,
      `return Function('return 1')();`,
      `return ({}).constructor.constructor('return process')();`,
      `return Object.getPrototypeOf(async function () {}).constructor('return process')();`,
      `return Object.getPrototypeOf(function* () {}).constructor('return process')();`,
    ]) {
      await expectCode(evaluateTransform(source, {}), 'runtime_error');
    }
  });

  test('context keys cannot override sandbox helpers or blocked globals', async () => {
    const context = JSON.parse(
      `{
        "process": "from-context",
        "Function": "from-context",
        "Date": "from-context",
        "random": "from-context",
        "now": "from-context",
        "__proto__": { "polluted": true },
        "input": { "value": 1 }
      }`,
    ) as Record<string, unknown>;
    const result = await evaluateTransform(
      `return {
        process: typeof process,
        fn: typeof Function,
        date: typeof Date,
        randomType: typeof random,
        nowType: typeof now,
        ctxProcess: ctx.process,
        ctxDate: ctx.Date,
        hostPolluted: typeof ({}).polluted
      };`,
      context,
    );
    expect(result).toEqual({
      process: 'undefined',
      fn: 'undefined',
      date: 'function',
      randomType: 'function',
      nowType: 'number',
      ctxProcess: 'from-context',
      ctxDate: 'from-context',
      hostPolluted: 'undefined',
    });
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'polluted')).toBeUndefined();
  });

  test('prototype pollution stays inside the disposable guest runtime', async () => {
    const first = await evaluateTransform(
      `Object.prototype.polluted = 'yes';
       Array.prototype.extra = 'yes';
       return { polluted: ({}).polluted, extra: [].extra };`,
      {},
    );
    expect(first).toEqual({ polluted: 'yes', extra: 'yes' });
    const second = await evaluateTransform(
      `return String(({}).polluted) + ':' + String([].extra);`,
      {},
    );
    expect(second).toBe('undefined:undefined');
    expect(Object.getOwnPropertyDescriptor(Object.prototype, 'polluted')).toBeUndefined();
    expect(Object.getOwnPropertyDescriptor(Array.prototype, 'extra')).toBeUndefined();
  });

  test('guest Date cannot reveal the host clock', async () => {
    const result = await evaluateTransform(
      `const d = new Date();
       return {
         now: Date.now(),
         ctorNow: d.constructor.now(),
         sameCtor: d.constructor === Date,
         iso: new Date().toISOString(),
         call: Date(),
         escape: typeof d.constructor.constructor
       };`,
      {},
      { now: 5000 },
    );
    expect(result).toEqual({
      now: 5000,
      ctorNow: 5000,
      sameCtor: true,
      iso: '1970-01-01T00:00:05.000Z',
      call: 'Thu Jan 01 1970 00:00:05 GMT+0000 (Coordinated Universal Time)',
      escape: 'undefined',
    });
  });

  test('Math.random cannot be restored to a non-deterministic source', async () => {
    const descriptor = await evaluateTransform(
      `const d = Object.getOwnPropertyDescriptor(Math, 'random');
       return { writable: d.writable, configurable: d.configurable, type: typeof d.value };`,
      {},
    );
    expect(descriptor).toEqual({ writable: false, configurable: false, type: 'function' });
    await expectCode(evaluateTransform(`Math.random = () => 0.5; return 1;`, {}), 'runtime_error');
  });

  test('async function syntax does not leak runtime resources', async () => {
    expect(await evaluateTransform(`async function f() { return 1; } return typeof f;`, {})).toBe(
      'function',
    );
    expect(await evaluateTransform(`return [1, 2].map((x) => x * 2);`, {})).toEqual([2, 4]);
  });
});

describe('sandbox denial of service guards', () => {
  test('infinite allocation loops cannot escape the timeout or memory limit', async () => {
    await expectCode(
      evaluateTransform(
        `const items = []; while (true) { items.push('x'.repeat(1024)); }`,
        {},
        {
          timeoutMs: 50,
          memoryBytes: 2 * 1024 * 1024,
        },
      ),
      'timeout',
    );
  });

  test('oversized single allocations hit the memory limit quickly', async () => {
    const start = performance.now();
    await expectCode(
      evaluateExpression(
        `'x'.repeat(16 * 1024 * 1024)`,
        {},
        {
          memoryBytes: 2 * 1024 * 1024,
          timeoutMs: 2000,
        },
      ),
      'memory_limit',
    );
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test('huge array and deep recursion are bounded', async () => {
    await expectCode(
      evaluateTransform(
        `return new Array(5000000).fill(1);`,
        {},
        {
          memoryBytes: 2 * 1024 * 1024,
          timeoutMs: 2000,
        },
      ),
      'memory_limit',
    );
    await expectCode(
      evaluateTransform(
        `const walk = () => walk(); return walk();`,
        {},
        {
          maxStackBytes: 64 * 1024,
          timeoutMs: 2000,
        },
      ),
      'stack_overflow',
    );
  });

  test('oversized source/input/output payloads are rejected before misuse', async () => {
    await expectCode(
      evaluateTransform(`return 1; // ${'x'.repeat(200)}`, {}, { maxSourceBytes: 100 }),
      'source_too_large',
    );
    await expectCode(
      evaluateTransform(`return 1;`, { input: 'x'.repeat(500) }, { maxInputBytes: 200 }),
      'input_too_large',
    );
    await expectCode(
      evaluateTransform(`return 'x'.repeat(1000);`, {}, { maxOutputBytes: 100 }),
      'output_too_large',
    );
  });
});
