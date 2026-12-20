import {
  DefaultIntrinsics,
  type QuickJSContext,
  type QuickJSHandle,
  type QuickJSRuntime,
  type QuickJSWASMModule,
} from 'quickjs-emscripten-core';
import { SandboxError } from './errors.ts';
import {
  classifyCompileError,
  classifyError,
  guestErrorOf,
  type InterruptReason,
} from './guest-error.ts';
import { SANDBOX_PRELUDE } from './guest-prelude.ts';
import { monotonicNow, type ResolvedOptions } from './options.ts';
import { utf8ByteLength } from './serialize.ts';

export type SandboxKind = 'transform' | 'expression';

export class SandboxRun {
  private readonly module: QuickJSWASMModule;
  private readonly source: string;
  private readonly contextJson: string;
  private readonly options: ResolvedOptions;
  private readonly kind: SandboxKind;
  private readonly handles: QuickJSHandle[] = [];
  private readonly deadline: number;
  private runtime: QuickJSRuntime | undefined;
  private interruptReason: InterruptReason | undefined;
  private context: QuickJSContext | undefined;

  constructor(
    module: QuickJSWASMModule,
    source: string,
    contextJson: string,
    options: ResolvedOptions,
    kind: SandboxKind,
  ) {
    this.module = module;
    this.source = source;
    this.contextJson = contextJson;
    this.options = options;
    this.kind = kind;
    this.deadline = monotonicNow() + options.limits.timeoutMs;
  }

  execute(): unknown {
    let result: unknown;
    let failed = false;
    let runError: unknown;
    try {
      result = this.run();
    } catch (error) {
      failed = true;
      runError = error;
    }
    let cleanupError: unknown;
    try {
      this.cleanup();
    } catch (error) {
      cleanupError = error;
    }
    if (failed) {
      throw runError;
    }
    if (cleanupError !== undefined) {
      throw cleanupError;
    }
    return result;
  }

  private run(): unknown {
    const runtime = this.module.newRuntime({
      memoryLimitBytes: this.options.limits.memoryBytes,
      maxStackSizeBytes: this.options.limits.maxStackBytes,
    });
    this.runtime = runtime;
    runtime.setInterruptHandler(() => this.shouldInterrupt());
    const context = runtime.newContext({
      intrinsics: {
        ...DefaultIntrinsics,
        Eval: true,
        Proxy: false,
        Promise: true,
        TypedArrays: false,
      },
    });
    this.context = context;
    const setupFn = this.compile(SANDBOX_PRELUDE, 'workflow-sandbox-prelude.js');
    const setupResult = this.call(
      setupFn,
      [
        this.track(context.newString(this.contextJson)),
        this.track(context.newNumber(this.options.nowMs)),
        this.track(context.newNumber(this.options.seed)),
        this.track(context.newNumber(this.options.limits.maxOutputBytes)),
      ],
      true,
    );
    const ctxHandle = this.track(context.getProp(setupResult, 'ctx'));
    const serializeHandle = this.track(context.getProp(setupResult, 'serialize'));
    if (context.typeof(serializeHandle) !== 'function') {
      throw new SandboxError('internal_error', 'runtime', 'Sandbox serializer is unavailable');
    }
    const filename = this.kind === 'transform' ? 'workflow-transform.js' : 'workflow-expression.js';
    const userFn = this.compile(this.buildUserCode(), filename);
    const args = this.kind === 'transform' ? [ctxHandle] : [];
    const resultHandle = this.call(userFn, args, false);
    return this.serializeResult(serializeHandle, resultHandle);
  }

  private buildUserCode(): string {
    if (this.kind === 'expression') {
      return `(function () {\n  'use strict';\n  return (\n${this.source}\n  );\n})`;
    }
    return `(function (ctx) {\n  'use strict';\n${this.source}\n})`;
  }

  private shouldInterrupt(): boolean {
    if (this.options.signal?.aborted) {
      this.interruptReason ??= 'aborted';
      return true;
    }
    if (monotonicNow() >= this.deadline) {
      this.interruptReason ??= 'timeout';
      return true;
    }
    return false;
  }

  private track<T extends QuickJSHandle>(handle: T): T {
    this.handles.push(handle);
    return handle;
  }

  private compile(code: string, filename: string): QuickJSHandle {
    const context = this.mustContext();
    const result = context.evalCode(code, filename, { type: 'global' });
    if (result.error !== undefined) {
      this.track(result.error);
      const guest = guestErrorOf(context, result.error, this.interruptReason);
      throw classifyCompileError(guest, this.interruptReason, this.options.limits, filename);
    }
    return this.track(result.value);
  }

  private call(fn: QuickJSHandle, args: QuickJSHandle[], internal: boolean): QuickJSHandle {
    const context = this.mustContext();
    const result = context.callFunction(fn, context.undefined, ...args);
    if (result.error !== undefined) {
      this.track(result.error);
      const guest = guestErrorOf(context, result.error, this.interruptReason);
      throw classifyError(guest, {
        output: false,
        internal,
        interruptReason: this.interruptReason,
        limits: this.options.limits,
      });
    }
    return this.track(result.value);
  }

  private serializeResult(serializeFn: QuickJSHandle, value: QuickJSHandle): unknown {
    const context = this.mustContext();
    const result = context.callFunction(serializeFn, context.undefined, value);
    if (result.error !== undefined) {
      this.track(result.error);
      const guest = guestErrorOf(context, result.error, this.interruptReason);
      throw classifyError(guest, {
        output: true,
        internal: false,
        interruptReason: this.interruptReason,
        limits: this.options.limits,
      });
    }
    const jsonHandle = this.track(result.value);
    if (context.typeof(jsonHandle) !== 'string') {
      throw new SandboxError('invalid_output', 'output', 'Sandbox serializer did not return JSON');
    }
    const json = context.getString(jsonHandle);
    const bytes = utf8ByteLength(json);
    if (bytes > this.options.limits.maxOutputBytes) {
      throw new SandboxError(
        'output_too_large',
        'output',
        `Sandbox result is ${bytes} bytes, exceeding maxOutputBytes (${this.options.limits.maxOutputBytes})`,
        { details: { bytes, limitBytes: this.options.limits.maxOutputBytes } },
      );
    }
    try {
      return JSON.parse(json) as unknown;
    } catch {
      throw new SandboxError('invalid_output', 'output', 'Sandbox returned invalid JSON');
    }
  }

  private mustContext(): QuickJSContext {
    if (this.context === undefined) {
      throw new SandboxError('internal_error', 'runtime', 'Sandbox context is not initialized');
    }
    return this.context;
  }

  private cleanup(): void {
    const runtime = this.runtime;
    const context = this.context;
    if (runtime !== undefined) {
      runtime.removeInterruptHandler();
    }
    let cleanupError: unknown;
    for (let i = this.handles.length - 1; i >= 0; i -= 1) {
      const handle = this.handles[i];
      if (handle?.alive) {
        try {
          handle.dispose();
        } catch (error) {
          cleanupError ??= error;
        }
      }
    }
    if (context?.alive) {
      try {
        context.dispose();
      } catch (error) {
        cleanupError ??= error;
      }
    }
    if (runtime?.alive) {
      try {
        runtime.dispose();
      } catch (error) {
        cleanupError ??= error;
      }
    }
    this.runtime = undefined;
    this.context = undefined;
    if (cleanupError !== undefined) {
      const message = cleanupError instanceof Error ? cleanupError.message : String(cleanupError);
      throw new SandboxError('internal_error', 'runtime', `Sandbox cleanup failed: ${message}`);
    }
  }
}
