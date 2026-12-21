import { runShellProcess } from 'harnesys';
import { PendingRunEventPort } from '../../domain/fleet/pending-run-event.port.ts';
import type { WorkerScriptRunCommand } from '../../domain/fleet/worker-command.ts';
import {
  WORKFLOW_SCRIPT_EVENT_TYPE,
  type WorkerScriptRunResult,
  type WorkflowScriptEventPayload,
  type WorkflowScriptRunRequest,
  workflowScriptRunIdOf,
} from '../../domain/fleet/workflow-script-run.port.ts';

export interface ScriptRunContext {
  orgId: string;
  nodeId: string;
  sendFrame: (payload: string) => void;
}

interface ScriptEntry {
  controller: AbortController;
  nextSeq: number;
  tail: Promise<void>;
  result?: WorkerScriptRunResult;
  running: boolean;
}

const DEFAULT_TIMEOUT_S = 300;
const OUTPUT_CHUNK_MAX = 16_000;

/** Worker-side execution of WORK_SCRIPT_RUN using the shared shell harness. */
export class WorkerScriptRunRegistry {
  private readonly entries = new Map<string, ScriptEntry>();

  constructor(private readonly pending: PendingRunEventPort) {}

  async run(command: WorkerScriptRunCommand, ctx: ScriptRunContext): Promise<void> {
    const key = this.keyOf(ctx.orgId, command.scriptId);
    const existing = this.entries.get(key);
    if (existing !== undefined) {
      if (existing.result !== undefined) {
        await this.emit(key, command.scriptId, ctx, existing, {
          phase: 'completed',
          result: existing.result,
        });
      }
      return;
    }
    const controller = new AbortController();
    const entry: ScriptEntry = {
      controller,
      nextSeq: 1,
      tail: Promise.resolve(),
      running: true,
    };
    this.entries.set(key, entry);
    await this.emit(key, command.scriptId, ctx, entry, { phase: 'started' });
    const request = toScriptRunRequest(command);
    const timeoutS = timeoutSecondsOf(request);
    const result = await runShellProcess({
      command: request.command,
      ...(request.args === undefined ? {} : { argv: [request.command, ...request.args] }),
      ...(request.shell === undefined ? {} : { shell: request.shell }),
      cwd: request.cwd,
      env: mergedEnv(request.env),
      ...(request.stdin === undefined ? {} : { stdin: request.stdin }),
      timeoutS,
      signal: controller.signal,
      ...(request.captureLimitChars === undefined
        ? {}
        : { captureLimitChars: request.captureLimitChars }),
      onOutput: (stream, chunk) => {
        if (!chunk) {
          return;
        }
        for (let offset = 0; offset < chunk.length; offset += OUTPUT_CHUNK_MAX) {
          const part = chunk.slice(offset, offset + OUTPUT_CHUNK_MAX);
          void this.emit(key, request.scriptId, ctx, entry, {
            phase: stream,
            chunk: part,
          });
        }
      },
    });
    const completed: WorkerScriptRunResult = {
      scriptId: request.scriptId,
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
      timedOut: result.timedOut,
      aborted: result.aborted,
      ...(result.spawnError === undefined ? {} : { spawnError: result.spawnError }),
    };
    entry.result = completed;
    entry.running = false;
    await this.emit(key, request.scriptId, ctx, entry, {
      phase: 'completed',
      result: completed,
    });
  }

  cancel(orgId: string, scriptId: string, reason?: string): boolean {
    const entry = this.entries.get(this.keyOf(orgId, scriptId));
    if (entry === undefined || !entry.running) {
      return false;
    }
    entry.controller.abort(reason ?? 'script cancelled');
    return true;
  }

  cancelOrg(orgId: string): void {
    for (const [key, entry] of this.entries) {
      if (key.startsWith(`${orgId}:`) && entry.running) {
        entry.controller.abort('org removed');
      }
    }
  }

  private emit(
    _key: string,
    scriptId: string,
    ctx: ScriptRunContext,
    entry: ScriptEntry,
    body:
      | { phase: 'started' }
      | { phase: 'stdout' | 'stderr'; chunk: string }
      | { phase: 'completed'; result: WorkerScriptRunResult },
  ): Promise<void> {
    entry.tail = entry.tail.then(async () => {
      const seq = entry.nextSeq;
      entry.nextSeq += 1;
      const event: WorkflowScriptEventPayload = {
        type: WORKFLOW_SCRIPT_EVENT_TYPE,
        scriptId,
        seq,
        at: new Date().toISOString(),
        ...body,
      };
      const runId = workflowScriptRunIdOf(scriptId);
      try {
        await this.pending.insert(ctx.orgId, {
          runId,
          leaseEpoch: 0,
          seq,
          payloadJson: JSON.stringify(event),
          createdAt: event.at,
        });
      } catch {
        // A duplicate pending row is harmless: the frame below still delivers it.
      }
      try {
        ctx.sendFrame(
          JSON.stringify({
            kind: 'RUN_EVENT',
            runId,
            leaseEpoch: 0,
            fromSeq: seq - 1,
            events: [event],
          }),
        );
      } catch {
        // Offline workers replay pending events after reconnect.
      }
    });
    return entry.tail;
  }

  private keyOf(orgId: string, scriptId: string): string {
    return `${orgId}:${scriptId}`;
  }
}

function toScriptRunRequest(command: WorkerScriptRunCommand): WorkflowScriptRunRequest {
  return {
    scriptId: command.scriptId,
    command: command.command,
    ...(command.args === undefined ? {} : { args: command.args }),
    ...(command.shell === undefined ? {} : { shell: command.shell }),
    cwd: command.cwd,
    ...(command.env === undefined ? {} : { env: command.env }),
    ...(command.stdin === undefined ? {} : { stdin: command.stdin }),
    ...(command.timeoutMs === undefined ? {} : { timeoutMs: command.timeoutMs }),
    ...(command.captureLimitChars === undefined
      ? {}
      : { captureLimitChars: command.captureLimitChars }),
  };
}

function timeoutSecondsOf(request: WorkflowScriptRunRequest): number {
  if (request.timeoutMs !== undefined && Number.isFinite(request.timeoutMs)) {
    return Math.max(1, Math.ceil(request.timeoutMs / 1000));
  }
  return DEFAULT_TIMEOUT_S;
}

function mergedEnv(declared: Record<string, string> | undefined): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'TMPDIR']) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  if (declared !== undefined) {
    Object.assign(env, declared);
  }
  return env;
}
