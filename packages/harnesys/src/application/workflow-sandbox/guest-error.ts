import type { QuickJSContext, QuickJSHandle } from 'quickjs-emscripten-core';
import { SandboxError } from './errors.ts';
import type { SandboxGuestError, SandboxLimits } from './types.ts';

export type InterruptReason = 'timeout' | 'aborted';

export interface ClassifyContext {
  output: boolean;
  internal: boolean;
  interruptReason: InterruptReason | undefined;
  limits: SandboxLimits;
}

const OUTPUT_TOO_LARGE_MARKER = '__SANDBOX_OUTPUT_TOO_LARGE__:';
const MAX_ERROR_TEXT = 2000;

function clipText(text: string, maxLength: number): string {
  if (text.length <= maxLength) {
    return text;
  }
  return `${text.slice(0, maxLength)}…`;
}

function objectMessage(record: Record<string, unknown>, fallback: string): string {
  if (typeof record.message === 'string') {
    return record.message;
  }
  if (typeof record.toString === 'function') {
    try {
      return String(record);
    } catch {
      return fallback;
    }
  }
  return fallback;
}

export function guestErrorOf(
  context: QuickJSContext,
  handle: QuickJSHandle,
  interruptReason: InterruptReason | undefined,
): SandboxGuestError {
  if (interruptReason !== undefined) {
    return { name: 'InternalError', message: 'interrupted' };
  }
  try {
    const dumped = context.dump(handle);
    if (typeof dumped === 'string') {
      return { name: 'Error', message: clipText(dumped, MAX_ERROR_TEXT) };
    }
    if (dumped !== null && typeof dumped === 'object') {
      const record = dumped as Record<string, unknown>;
      const name = typeof record.name === 'string' ? record.name : 'Error';
      const message = clipText(objectMessage(record, name), MAX_ERROR_TEXT);
      const stack = typeof record.stack === 'string' ? clipText(record.stack, MAX_ERROR_TEXT) : '';
      return stack ? { name, message, stack } : { name, message };
    }
    return { name: 'Error', message: 'Unknown sandbox error' };
  } catch {
    return { name: 'Error', message: 'Unreadable sandbox error' };
  }
}

export function interruptError(
  interruptReason: InterruptReason,
  limits: SandboxLimits,
): SandboxError {
  if (interruptReason === 'aborted') {
    return new SandboxError('aborted', 'runtime', 'Sandbox evaluation was aborted');
  }
  return new SandboxError('timeout', 'runtime', `Sandbox timed out after ${limits.timeoutMs} ms`, {
    details: { timeoutMs: limits.timeoutMs },
  });
}

export function classifyCompileError(
  guest: SandboxGuestError,
  interruptReason: InterruptReason | undefined,
  limits: SandboxLimits,
  filename: string,
): SandboxError {
  if (interruptReason !== undefined) {
    return interruptError(interruptReason, limits);
  }
  return new SandboxError('syntax_error', 'compile', `Sandbox compile error: ${guest.message}`, {
    guestError: guest,
    details: { filename },
  });
}

export function classifyError(guest: SandboxGuestError, ctx: ClassifyContext): SandboxError {
  if (ctx.interruptReason !== undefined) {
    return interruptError(ctx.interruptReason, ctx.limits);
  }
  if (guest.name === 'InternalError' && /out of memory/i.test(guest.message)) {
    return new SandboxError(
      'memory_limit',
      'runtime',
      `Sandbox exceeded memory limit (${ctx.limits.memoryBytes} bytes)`,
      { guestError: guest, details: { memoryBytes: ctx.limits.memoryBytes } },
    );
  }
  if (/stack overflow/i.test(guest.message)) {
    return new SandboxError('stack_overflow', 'runtime', 'Sandbox exceeded maximum stack size', {
      guestError: guest,
      details: { maxStackBytes: ctx.limits.maxStackBytes },
    });
  }
  if (ctx.internal) {
    return new SandboxError(
      'internal_error',
      'runtime',
      `Sandbox initialization failed: ${guest.message}`,
      { guestError: guest },
    );
  }
  if (!ctx.output) {
    const message = guest.message ? `${guest.name}: ${guest.message}` : guest.name;
    return new SandboxError('runtime_error', 'runtime', message, { guestError: guest });
  }
  if (guest.message.startsWith(OUTPUT_TOO_LARGE_MARKER)) {
    const chars = Number(guest.message.slice(OUTPUT_TOO_LARGE_MARKER.length));
    const details: Record<string, unknown> = { limitBytes: ctx.limits.maxOutputBytes };
    if (Number.isFinite(chars)) {
      details.chars = chars;
    }
    return new SandboxError(
      'output_too_large',
      'output',
      `Sandbox result exceeds maxOutputBytes (${ctx.limits.maxOutputBytes} bytes)`,
      { details },
    );
  }
  return new SandboxError(
    'invalid_output',
    'output',
    `Sandbox result is not JSON-serializable: ${guest.message}`,
    { guestError: guest },
  );
}
