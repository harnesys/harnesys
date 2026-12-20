import { describe, expect, test } from 'bun:test';
import {
  evaluateExpression,
  evaluateTransform,
  isSandboxError,
  SandboxError,
  type SandboxErrorCode,
  type SandboxStage,
} from './index.ts';

async function captureError(
  promise: Promise<unknown>,
  expected: { code: SandboxErrorCode; stage: SandboxStage },
): Promise<SandboxError> {
  try {
    await promise;
  } catch (error) {
    expect(isSandboxError(error)).toBe(true);
    const sandboxError = error as SandboxError;
    expect(sandboxError.code).toBe(expected.code);
    expect(sandboxError.stage).toBe(expected.stage);
    return sandboxError;
  }
  throw new Error('Expected sandbox evaluation to fail');
}

describe('structured errors and safe output', () => {
  test('reports syntax errors in compile stage', async () => {
    const error = await captureError(evaluateTransform(`return (`, {}), {
      code: 'syntax_error',
      stage: 'compile',
    });
    expect(error.guestError?.name).toBe('SyntaxError');
    await captureError(evaluateExpression(`1 + * 2`, {}), {
      code: 'syntax_error',
      stage: 'compile',
    });
  });

  test('reports guest runtime errors with the guest error name and message', async () => {
    const error = await captureError(evaluateTransform(`throw new TypeError('boom');`, {}), {
      code: 'runtime_error',
      stage: 'runtime',
    });
    expect(error.message).toContain('TypeError');
    expect(error.message).toContain('boom');
    expect(error.guestError?.name).toBe('TypeError');
    expect(error.guestError?.message).toBe('boom');
    expect(error.guestError?.stack?.length).toBeLessThanOrEqual(2001);

    const expressionError = await captureError(evaluateExpression(`missing.value`, {}), {
      code: 'runtime_error',
      stage: 'runtime',
    });
    expect(expressionError.guestError?.name).toBe('ReferenceError');
  });

  test('rejects output that is not safe JSON', async () => {
    const invalidCases = [
      `return undefined;`,
      `const x = 1;`,
      `return () => 1;`,
      `return Symbol('x');`,
      `return 10n;`,
      `const a = {}; a.self = a; return a;`,
      `return { toJSON() { throw new Error('nope'); } };`,
      `return Promise.resolve(1);`,
      `return (async () => 1)();`,
    ];
    for (const source of invalidCases) {
      await captureError(evaluateTransform(source, {}), {
        code: 'invalid_output',
        stage: 'output',
      });
    }
  });

  test('timeout also covers result serialization', async () => {
    await captureError(
      evaluateTransform(`return { toJSON() { while (true) {} } };`, {}, { timeoutMs: 40 }),
      { code: 'timeout', stage: 'runtime' },
    );
  });
});
