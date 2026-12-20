import { describe, expect, test } from 'bun:test';
import {
  evaluateExpression,
  evaluateTransform,
  isSandboxError,
  SandboxError,
  type SandboxErrorCode,
  type SandboxStage,
} from './index.ts';

interface ExpectedError {
  code: SandboxErrorCode;
  stage: SandboxStage;
  path?: string;
}

async function captureError(
  promise: Promise<unknown>,
  expected: ExpectedError,
): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    expect(isSandboxError(error)).toBe(true);
    const sandboxError = error as SandboxError;
    expect(sandboxError.name).toBe('SandboxError');
    expect(sandboxError.code).toBe(expected.code);
    expect(sandboxError.stage).toBe(expected.stage);
    expect(typeof sandboxError.message).toBe('string');
    if (expected.path !== undefined) {
      expect(sandboxError.path).toBe(expected.path);
    }
    return sandboxError;
  }
  throw new Error('Expected sandbox evaluation to fail');
}

describe('limits and validation', () => {
  test('stops infinite loops in transforms and expressions on timeout', async () => {
    for (const run of [
      () => evaluateTransform(`while (true) {}`, {}, { timeoutMs: 50 }),
      () => evaluateExpression(`(() => { while (true) {} })()`, {}, { timeoutMs: 50 }),
    ]) {
      const start = performance.now();
      const error = await captureError(run(), { code: 'timeout', stage: 'runtime' });
      expect(error.details?.timeoutMs).toBe(50);
      expect(performance.now() - start).toBeLessThan(2000);
    }
  });

  test('interrupts catastrophic regular expressions on timeout', async () => {
    const start = performance.now();
    await captureError(
      evaluateExpression(`/^(a+)+$/.test('a'.repeat(36) + 'b')`, {}, { timeoutMs: 40 }),
      { code: 'timeout', stage: 'runtime' },
    );
    expect(performance.now() - start).toBeLessThan(2000);
  });

  test('aborts pre-aborted signals without executing code', async () => {
    const controller = new AbortController();
    controller.abort();
    await captureError(evaluateTransform(`return 1;`, {}, { signal: controller.signal }), {
      code: 'aborted',
      stage: 'runtime',
    });
    const expressionError = await captureError(
      evaluateExpression(`1 + 1`, {}, { signal: controller.signal }),
      { code: 'aborted', stage: 'runtime' },
    );
    expect(expressionError.message).toContain('aborted');
  });

  test('enforces the memory limit with a fast deterministic failure', async () => {
    const start = performance.now();
    const error = await captureError(
      evaluateTransform(
        `return 'x'.repeat(8 * 1024 * 1024);`,
        {},
        {
          memoryBytes: 2 * 1024 * 1024,
          timeoutMs: 2000,
        },
      ),
      { code: 'memory_limit', stage: 'runtime' },
    );
    expect(error.details?.memoryBytes).toBe(2 * 1024 * 1024);
    expect(performance.now() - start).toBeLessThan(2000);
    await captureError(
      evaluateExpression(
        `new Array(10000000).fill(0).length`,
        {},
        {
          memoryBytes: 2 * 1024 * 1024,
          timeoutMs: 2000,
        },
      ),
      { code: 'memory_limit', stage: 'runtime' },
    );
  });

  test('enforces the stack limit', async () => {
    await captureError(
      evaluateTransform(
        `function recurse() { return recurse(); } return recurse();`,
        {},
        {
          maxStackBytes: 64 * 1024,
        },
      ),
      { code: 'stack_overflow', stage: 'runtime' },
    );
  });

  test('rejects oversized sources and invalid sources', async () => {
    await captureError(evaluateTransform(`return 12345;`, {}, { maxSourceBytes: 4 }), {
      code: 'source_too_large',
      stage: 'source',
    });
    await captureError(evaluateExpression(`1 + 1`, {}, { maxSourceBytes: 2 }), {
      code: 'source_too_large',
      stage: 'source',
    });
    await captureError(evaluateTransform(`   `, {}), { code: 'invalid_source', stage: 'source' });
    await captureError(evaluateExpression(``, {}), { code: 'invalid_source', stage: 'source' });
    const badSource: unknown = 42;
    await captureError(evaluateTransform(badSource as string, {}), {
      code: 'invalid_source',
      stage: 'source',
    });
  });

  test('enforces input size and validates context JSON with paths', async () => {
    await captureError(
      evaluateExpression(`true`, { input: 'x'.repeat(200) }, { maxInputBytes: 100 }),
      { code: 'input_too_large', stage: 'input' },
    );
    const cycle: Record<string, unknown> = {};
    cycle.self = cycle;
    await captureError(evaluateTransform(`return 1;`, { input: cycle }), {
      code: 'invalid_input',
      stage: 'input',
      path: '$.input.self',
    });
    await captureError(evaluateTransform(`return 1;`, { input: { fn: () => 1 } }), {
      code: 'invalid_input',
      stage: 'input',
      path: '$.input.fn',
    });
    await captureError(evaluateTransform(`return 1;`, { input: { big: 10n } }), {
      code: 'invalid_input',
      stage: 'input',
      path: '$.input.big',
    });
    await captureError(evaluateTransform(`return 1;`, { input: { count: Number.NaN } }), {
      code: 'invalid_input',
      stage: 'input',
      path: '$.input.count',
    });
    await captureError(evaluateTransform(`return 1;`, []), {
      code: 'invalid_input',
      stage: 'input',
      path: '$',
    });
    await captureError(evaluateTransform(`return 1;`, { when: new Date(0) }), {
      code: 'invalid_input',
      stage: 'input',
      path: '$.when',
    });
  });

  test('enforces output size in characters and UTF-8 bytes', async () => {
    const error = await captureError(
      evaluateTransform(`return 'x'.repeat(2048);`, {}, { maxOutputBytes: 512 }),
      { code: 'output_too_large', stage: 'output' },
    );
    expect(error.details?.limitBytes).toBe(512);
    await captureError(evaluateTransform(`return 'я'.repeat(200);`, {}, { maxOutputBytes: 300 }), {
      code: 'output_too_large',
      stage: 'output',
    });
    await captureError(evaluateExpression(`'x'.repeat(2 * 1024 * 1024)`, {}), {
      code: 'output_too_large',
      stage: 'output',
    });
  });

  test('validates options', async () => {
    const badSignal: unknown = { nope: true };
    const cases: Array<() => Promise<unknown>> = [
      () => evaluateTransform(`return 1`, {}, { timeoutMs: 0 }),
      () => evaluateTransform(`return 1`, {}, { memoryBytes: 1024 }),
      () => evaluateTransform(`return 1`, {}, { maxStackBytes: 1024 }),
      () => evaluateTransform(`return 1`, {}, { maxInputBytes: 0 }),
      () => evaluateTransform(`return 1`, {}, { now: 'not-a-date' }),
      () => evaluateTransform(`return 1`, {}, { randomSeed: Number.POSITIVE_INFINITY }),
      () => evaluateTransform(`return 1`, {}, { signal: badSignal as AbortSignal }),
    ];
    for (const run of cases) {
      await captureError(run(), { code: 'invalid_options', stage: 'options' });
    }
  });
});
