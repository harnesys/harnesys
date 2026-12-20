import { SandboxError } from './errors.ts';
import { utf8ByteLength } from './serialize.ts';
import {
  DEFAULT_SANDBOX_LIMITS,
  type SandboxLimits,
  type SandboxNowInput,
  type SandboxOptions,
  type SandboxSeedInput,
} from './types.ts';

export interface ResolvedOptions {
  limits: SandboxLimits;
  nowMs: number;
  seed: number;
  signal: AbortSignal | undefined;
}

const MAX_DATE_MS = 8.64e15;
const MIN_MEMORY_BYTES = 256 * 1024;
const MIN_STACK_BYTES = 16 * 1024;

function invalidOptions(message: string): never {
  throw new SandboxError('invalid_options', 'options', message);
}

export function monotonicNow(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now();
  }
  return Date.now();
}

function isAbortSignal(value: unknown): value is AbortSignal {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { aborted?: unknown }).aborted === 'boolean'
  );
}

function resolveNow(value: SandboxNowInput | undefined): number {
  if (value === undefined) {
    return 0;
  }
  let nowMs: number;
  if (value instanceof Date) {
    nowMs = value.getTime();
  } else if (typeof value === 'number') {
    nowMs = value;
  } else if (typeof value === 'string') {
    nowMs = Date.parse(value);
  } else {
    invalidOptions('Sandbox option "now" must be a finite epoch ms, ISO string, or Date');
  }
  if (!Number.isFinite(nowMs) || Math.abs(nowMs) > MAX_DATE_MS) {
    invalidOptions('Sandbox option "now" is outside the valid Date range');
  }
  return nowMs;
}

function fnv1a(text: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

function resolveSeed(value: SandboxSeedInput | undefined): number {
  if (value === undefined) {
    return 0;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      invalidOptions('Sandbox option "randomSeed" must be finite');
    }
    return value >>> 0;
  }
  if (typeof value === 'string') {
    return fnv1a(value);
  }
  invalidOptions('Sandbox option "randomSeed" must be a finite number or string');
}

function resolveIntegerLimit(
  name: keyof SandboxLimits,
  value: number | undefined,
  fallback: number,
  minimum: number,
): number {
  if (value === undefined) {
    return fallback;
  }
  if (!Number.isInteger(value) || value < minimum) {
    invalidOptions(`Sandbox limit "${name}" must be an integer >= ${minimum}`);
  }
  return value;
}

function resolveTimeout(value: number | undefined): number {
  if (value === undefined) {
    return DEFAULT_SANDBOX_LIMITS.timeoutMs;
  }
  if (!Number.isFinite(value) || value <= 0) {
    invalidOptions('Sandbox limit "timeoutMs" must be a finite number > 0');
  }
  return value;
}

function resolveLimits(options: SandboxOptions): SandboxLimits {
  return {
    timeoutMs: resolveTimeout(options.timeoutMs),
    memoryBytes: resolveIntegerLimit(
      'memoryBytes',
      options.memoryBytes,
      DEFAULT_SANDBOX_LIMITS.memoryBytes,
      MIN_MEMORY_BYTES,
    ),
    maxStackBytes: resolveIntegerLimit(
      'maxStackBytes',
      options.maxStackBytes,
      DEFAULT_SANDBOX_LIMITS.maxStackBytes,
      MIN_STACK_BYTES,
    ),
    maxSourceBytes: resolveIntegerLimit(
      'maxSourceBytes',
      options.maxSourceBytes,
      DEFAULT_SANDBOX_LIMITS.maxSourceBytes,
      1,
    ),
    maxInputBytes: resolveIntegerLimit(
      'maxInputBytes',
      options.maxInputBytes,
      DEFAULT_SANDBOX_LIMITS.maxInputBytes,
      1,
    ),
    maxOutputBytes: resolveIntegerLimit(
      'maxOutputBytes',
      options.maxOutputBytes,
      DEFAULT_SANDBOX_LIMITS.maxOutputBytes,
      1,
    ),
  };
}

export function resolveOptions(options: SandboxOptions | undefined): ResolvedOptions {
  if (options === undefined) {
    return {
      limits: { ...DEFAULT_SANDBOX_LIMITS },
      nowMs: 0,
      seed: 0,
      signal: undefined,
    };
  }
  if (options === null || typeof options !== 'object') {
    invalidOptions('Sandbox options must be an object');
  }
  if (options.signal !== undefined && !isAbortSignal(options.signal)) {
    invalidOptions('Sandbox option "signal" must be an AbortSignal');
  }
  return {
    limits: resolveLimits(options),
    nowMs: resolveNow(options.now),
    seed: resolveSeed(options.randomSeed),
    signal: options.signal,
  };
}

export function assertSource(source: unknown, maxBytes: number, label: string): string {
  if (typeof source !== 'string') {
    throw new SandboxError('invalid_source', 'source', `Sandbox ${label} must be a string`);
  }
  if (source.trim().length === 0) {
    throw new SandboxError('invalid_source', 'source', `Sandbox ${label} must not be empty`);
  }
  const bytes = utf8ByteLength(source);
  if (bytes > maxBytes) {
    throw new SandboxError(
      'source_too_large',
      'source',
      `Sandbox ${label} is ${bytes} bytes, exceeding maxSourceBytes (${maxBytes})`,
      { details: { bytes, limitBytes: maxBytes } },
    );
  }
  return source;
}
