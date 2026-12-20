import { Injectable } from '@harnesys/brix';
import type { WorkflowWorkspaceRef } from '@harnesys/contracts';
import { runShellProcess } from 'harnesys';
import { WorkflowScriptRunPort } from '../../../domain/fleet/workflow-script-run.port.ts';
import { WorkflowClockPort } from '../../../domain/workflow/run/workflow-clock.port.ts';
import type {
  WorkflowScriptPlacementPort,
  WorkflowScriptRunInput,
  WorkflowScriptRunOutcome,
} from '../../../domain/workflow/run/workflow-script.port.ts';
import { WorkflowScriptExecutorPort } from '../../../domain/workflow/run/workflow-script.port.ts';

const CAPTURE_LIMIT_CHARS = 1_000_000;
const REMOTE_WAIT_GRACE_MS = 5_000;

interface ActiveScript {
  controller: AbortController;
  placement: { kind: 'local' } | { kind: 'remote'; nodeId: string };
  scriptId?: string;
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

@Injectable()
export class HybridWorkflowScriptExecutor extends WorkflowScriptExecutorPort {
  private readonly active = new Map<string, ActiveScript>();

  constructor(
    private readonly placement: WorkflowScriptPlacementPort,
    private readonly remoteRuns: WorkflowScriptRunPort,
    private readonly clock: WorkflowClockPort,
  ) {
    super();
  }

  override async preflight(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
    workspace?: WorkflowWorkspaceRef;
    cwd?: string;
    issueId?: string;
  }): Promise<{ ok: true } | { ok: false; message: string; details?: Record<string, unknown> }> {
    const placement = await this.placement.resolvePlacement({
      orgId: input.orgId,
      ...(input.workspace === undefined ? {} : { workspace: input.workspace }),
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
      runId: input.runId,
    });
    if (placement.kind === 'unavailable') {
      return {
        ok: false,
        message: placement.message,
        ...(placement.details === undefined ? {} : { details: placement.details }),
      };
    }
    return { ok: true };
  }

  override async execute(input: WorkflowScriptRunInput): Promise<WorkflowScriptRunOutcome> {
    const accepted = await this.placement.resolvePlacement({
      orgId: input.orgId,
      ...(input.workspace === undefined ? {} : { workspace: input.workspace }),
      ...(input.cwd === undefined ? {} : { cwd: input.cwd }),
      ...(input.issueId === undefined ? {} : { issueId: input.issueId }),
      runId: input.runId,
    });
    if (accepted.kind === 'unavailable') {
      return {
        status: 'unavailable',
        message: accepted.message,
        ...(accepted.details === undefined ? {} : { details: accepted.details }),
      };
    }
    const key = this.keyOf(input.orgId, input.runId, input.stepPathKey);
    const controller = new AbortController();
    const unlink = linkAbort(input.signal, controller);
    try {
      if (accepted.kind === 'local') {
        this.active.set(key, { controller, placement: { kind: 'local' } });
        return await this.runLocal(input, accepted.cwd, controller.signal);
      }
      const scriptId = this.clock.newId();
      this.active.set(key, { controller, placement: { kind: 'remote', nodeId: accepted.nodeId }, scriptId });
      return await this.runRemote(input, accepted, scriptId, controller.signal);
    } finally {
      unlink();
      this.active.delete(key);
    }
  }

  override async cancel(input: {
    orgId: string;
    runId: string;
    stepPathKey: string;
    scriptRunId?: string;
  }): Promise<void> {
    const key = this.keyOf(input.orgId, input.runId, input.stepPathKey);
    const entry = this.active.get(key);
    if (entry === undefined) {
      return;
    }
    entry.controller.abort('workflow step cancelled');
    if (entry.placement.kind === 'remote') {
      const scriptId = input.scriptRunId ?? entry.scriptId;
      if (scriptId !== undefined) {
        await this.remoteRuns.cancel({
          orgId: input.orgId,
          nodeId: entry.placement.nodeId,
          scriptId,
          reason: 'workflow step cancelled',
        });
      }
    }
  }

  private async runLocal(
    input: WorkflowScriptRunInput,
    cwd: string,
    signal: AbortSignal,
  ): Promise<WorkflowScriptRunOutcome> {
    const timeoutS = Math.max(1, Math.ceil(input.timeoutMs / 1000));
    const result = await runShellProcess({
      command: input.command,
      ...(input.args === undefined ? {} : { argv: [input.command, ...input.args] }),
      ...(input.args === undefined ? { shell: input.shell } : {}),
      cwd,
      env: mergedEnv(input.env),
      stdin: input.stdin,
      timeoutS,
      signal,
      captureLimitChars: CAPTURE_LIMIT_CHARS,
    });
    if (result.timedOut) {
      return {
        status: 'timeout',
        durationMs: result.durationMs,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }
    if (result.aborted) {
      return { status: 'cancelled', durationMs: result.durationMs };
    }
    if (result.spawnError !== undefined) {
      return {
        status: 'failed',
        exitCode: null,
        stdout: result.stdout,
        stderr: result.stderr,
        durationMs: result.durationMs,
        message: `script spawn failed: ${result.spawnError}`,
        details: { spawnError: result.spawnError },
      };
    }
    if (result.exitCode !== 0) {
      return {
        status: 'failed',
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        durationMs: result.durationMs,
        message: `script exited with code ${result.exitCode ?? 'signal'}`,
        details: { exitCode: result.exitCode },
      };
    }
    return {
      status: 'ok',
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    };
  }

  private async runRemote(
    input: WorkflowScriptRunInput,
    placement: { kind: 'remote'; nodeId: string; cwd: string },
    scriptId: string,
    signal: AbortSignal,
  ): Promise<WorkflowScriptRunOutcome> {
    await this.remoteRuns.start({
      orgId: input.orgId,
      nodeId: placement.nodeId,
      request: {
        scriptId,
        command: input.command,
        ...(input.args === undefined ? {} : { args: input.args }),
        shell: input.shell,
        cwd: placement.cwd,
        ...(input.env === undefined ? {} : { env: input.env }),
        stdin: input.stdin,
        timeoutMs: input.timeoutMs,
        captureLimitChars: CAPTURE_LIMIT_CHARS,
      },
    });
    const result = await this.remoteRuns.waitForResult(input.orgId, scriptId, {
      timeoutMs: input.timeoutMs + REMOTE_WAIT_GRACE_MS,
      signal,
    });
    if (result === null) {
      return {
        status: signal.aborted ? 'cancelled' : 'timeout',
        durationMs: input.timeoutMs,
        stdout: '',
        stderr: '',
      };
    }
    if (result.timedOut) {
      return {
        status: 'timeout',
        durationMs: result.durationMs,
        stdout: result.stdout,
        stderr: result.stderr,
      };
    }
    if (result.aborted) {
      return { status: 'cancelled', durationMs: result.durationMs };
    }
    if (result.spawnError !== undefined || result.exitCode !== 0) {
      return {
        status: 'failed',
        exitCode: result.exitCode,
        stdout: result.stdout,
        stderr: result.stderr,
        durationMs: result.durationMs,
        message:
          result.spawnError === undefined
            ? `script exited with code ${result.exitCode ?? 'signal'}`
            : `script spawn failed: ${result.spawnError}`,
        details: {
          ...(result.spawnError === undefined ? {} : { spawnError: result.spawnError }),
          exitCode: result.exitCode,
        },
      };
    }
    return {
      status: 'ok',
      exitCode: result.exitCode,
      stdout: result.stdout,
      stderr: result.stderr,
      durationMs: result.durationMs,
    };
  }

  private keyOf(orgId: string, runId: string, stepPathKey: string): string {
    return `${orgId}\u0000${runId}\u0000${stepPathKey}`;
  }
}

function linkAbort(signal: AbortSignal | undefined, controller: AbortController): () => void {
  if (signal === undefined) {
    return () => {};
  }
  if (signal.aborted) {
    controller.abort();
    return () => {};
  }
  const abort = (): void => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  return () => signal.removeEventListener('abort', abort);
}
