export const SANDBOX_RUNTIME = {
  engine: 'quickjs',
  execution: 'wasm-sync',
  corePackage: 'quickjs-emscripten-core',
  coreVersion: '0.32.0',
  variantPackage: '@jitl/quickjs-singlefile-cjs-release-sync',
  variantVersion: '0.32.0',
} as const;

export interface SandboxLimits {
  /** Hard wall-clock budget for a single evaluation (compile + execute + serialize). */
  timeoutMs: number;
  /** QuickJS heap limit in bytes. */
  memoryBytes: number;
  /** QuickJS stack limit in bytes. */
  maxStackBytes: number;
  /** Maximum UTF-8 byte length of the source / expression. */
  maxSourceBytes: number;
  /** Maximum UTF-8 byte length of the serialized JSON context. */
  maxInputBytes: number;
  /** Maximum UTF-8 byte length of the serialized JSON result. */
  maxOutputBytes: number;
}

export const DEFAULT_SANDBOX_LIMITS: Readonly<SandboxLimits> = {
  timeoutMs: 1000,
  memoryBytes: 32 * 1024 * 1024,
  maxStackBytes: 512 * 1024,
  maxSourceBytes: 64 * 1024,
  maxInputBytes: 1024 * 1024,
  maxOutputBytes: 1024 * 1024,
};

export type SandboxNowInput = number | string | Date;
export type SandboxSeedInput = number | string;

export interface SandboxOptions extends Partial<SandboxLimits> {
  /** Controlled clock exposed as `now` (epoch ms), `nowIso`, and guest `Date`. Defaults to 0. */
  now?: SandboxNowInput;
  /** Seed for the deterministic PRNG (`random()` / `Math.random()`). Defaults to 0. */
  randomSeed?: SandboxSeedInput;
  /** Checked before evaluation and between bytecode steps; aborts with code `aborted`. */
  signal?: AbortSignal;
}

export const SANDBOX_ERROR_CODES = [
  'invalid_options',
  'invalid_source',
  'source_too_large',
  'invalid_input',
  'input_too_large',
  'syntax_error',
  'runtime_error',
  'timeout',
  'aborted',
  'memory_limit',
  'stack_overflow',
  'invalid_output',
  'output_too_large',
  'internal_error',
] as const;

export type SandboxErrorCode = (typeof SANDBOX_ERROR_CODES)[number];

export type SandboxStage = 'options' | 'source' | 'input' | 'compile' | 'runtime' | 'output';

export interface SandboxGuestError {
  name: string;
  message: string;
  stack?: string;
}
