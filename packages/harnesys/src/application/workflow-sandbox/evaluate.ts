import { SandboxError } from './errors.ts';
import { assertSource, resolveOptions } from './options.ts';
import { getSandboxQuickJS } from './quickjs-module.ts';
import { type SandboxKind, SandboxRun } from './sandbox-run.ts';
import { serializeContext } from './serialize.ts';
import type { SandboxOptions } from './types.ts';

async function evaluate(
  source: unknown,
  context: unknown,
  options: SandboxOptions | undefined,
  kind: SandboxKind,
): Promise<unknown> {
  const resolved = resolveOptions(options);
  const label = kind === 'transform' ? 'transform source' : 'expression';
  const checkedSource = assertSource(source, resolved.limits.maxSourceBytes, label);
  if (resolved.signal?.aborted) {
    throw new SandboxError('aborted', 'runtime', 'Sandbox evaluation was aborted');
  }
  const contextJson = serializeContext(context, resolved.limits.maxInputBytes);
  const module = await getSandboxQuickJS();
  if (resolved.signal?.aborted) {
    throw new SandboxError('aborted', 'runtime', 'Sandbox evaluation was aborted');
  }
  return new SandboxRun(module, checkedSource, contextJson, resolved, kind).execute();
}

export function evaluateTransform(
  source: string,
  context: unknown,
  options?: SandboxOptions,
): Promise<unknown> {
  return evaluate(source, context, options, 'transform');
}

export function evaluateExpression(
  expression: string,
  context: unknown,
  options?: SandboxOptions,
): Promise<unknown> {
  return evaluate(expression, context, options, 'expression');
}
