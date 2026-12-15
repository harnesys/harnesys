import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { HookRunStatus, TriggerScript } from '@harnesys/contracts';
import { TriggerScriptRunRepositoryPort } from '../../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { type FireScriptContext, scriptContextOf } from './fire-script-context.ts';
import { harnessEnv, stdinDoc, summaryOf, tailOf } from './trigger-script-harness.ts';
import { scriptStatusOf } from './trigger-script-policy.ts';
import {
  TriggerScriptProcessPort,
  type TriggerScriptProcessResult,
} from './trigger-script-process.port.ts';
import { scriptRunMeta } from './trigger-script-types.ts';

const LOG_FLUSH_MS = 1000;

/** A job may run for an hour; only the recent output is kept for gate evaluation. */
const MAX_CAPTURE_CHARS = 512 * 1024;

/**
 * Owns the run row of a detached script job: insert `running`, stream the
 * output tail while the process lives, then settle it. Trigger decisions stay
 * in TriggerScriptJobService.
 */
@Injectable()
export class TriggerScriptJobExecutor {
  private readonly logger: Logger;

  constructor(
    private readonly process: TriggerScriptProcessPort,
    private readonly runs: TriggerScriptRunRepositoryPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addon-trigger-script-run');
  }

  async startRow(context: FireScriptContext, cwd: string): Promise<string> {
    const input = context.input;
    const jobId = crypto.randomUUID();
    await this.runs.start({
      id: jobId,
      orgId: input.orgId,
      instanceId: input.instanceId,
      addonId: input.addonId,
      stage: 'pre',
      runId: null,
      cwd,
      createdAt: new Date().toISOString(),
    });
    return jobId;
  }

  async recordUnavailable(
    context: FireScriptContext,
    summary: string,
    status: 'failed' | 'skipped' = 'failed',
  ): Promise<void> {
    await this.runs.record({
      orgId: context.input.orgId,
      instanceId: context.input.instanceId,
      addonId: context.input.addonId,
      stage: 'pre',
      runId: null,
      status,
      exitCode: null,
      durationMs: 0,
      cwd: '',
      gateVerdict: null,
      summary,
      stdout: '',
      stderr: '',
      createdAt: new Date().toISOString(),
    });
  }

  async execute(
    context: FireScriptContext,
    script: TriggerScript,
    jobId: string,
    cwd: string,
    signal: AbortSignal,
  ): Promise<TriggerScriptProcessResult> {
    const startedAt = Date.now();
    const tails = { stdout: '', stderr: '' };
    let lastFlush = startedAt;
    let writes: Promise<void> = Promise.resolve();
    const flush = (): void => {
      const now = Date.now();
      if (now - lastFlush < LOG_FLUSH_MS) {
        return;
      }
      lastFlush = now;
      const stdout = tails.stdout;
      const stderr = tails.stderr;
      writes = writes
        .then(() => this.runs.updateLog({ orgId: context.input.orgId, id: jobId, stdout, stderr }))
        .catch((error: unknown) => {
          this.logger.warn(
            { orgId: context.input.orgId, jobId, error: errorMessage(error) },
            'trigger script log flush failed',
          );
        });
    };
    const scriptContext = scriptContextOf(context);
    let result: TriggerScriptProcessResult;
    try {
      result = await this.process.run({
        script,
        cwd,
        stdin: stdinDoc('pre', scriptContext, cwd),
        meta: scriptRunMeta('pre', scriptContext),
        env: harnessEnv('pre', scriptContext, cwd),
        signal,
        captureLimitChars: MAX_CAPTURE_CHARS,
        onOutput: (stream, chunk) => {
          tails[stream] = tailOf(tails[stream] + chunk);
          flush();
        },
      });
    } catch (error) {
      const message = errorMessage(error);
      await writes;
      await this.failRow(context, jobId, startedAt, message);
      throw error;
    }
    await writes;
    const status = scriptStatusOf(result);
    await this.finishRow(context, jobId, {
      status,
      exitCode: result.exitCode,
      durationMs: result.durationMs,
      summary: summaryOf('pre', status, result),
      stdout: tailOf(result.stdout),
      stderr: tailOf(result.stderr),
    });
    return result;
  }

  async failRow(
    context: FireScriptContext,
    jobId: string,
    startedAt: number,
    message: string,
  ): Promise<void> {
    await this.finishRow(context, jobId, {
      status: 'failed',
      exitCode: null,
      durationMs: Date.now() - startedAt,
      summary: `pre failed to run: ${message}`,
      stdout: '',
      stderr: '',
    });
  }

  async interruptRunning(orgId: string, finishedAt: string, startedBefore: string): Promise<void> {
    await this.runs.interruptRunning(orgId, finishedAt, startedBefore);
  }

  private async finishRow(
    context: FireScriptContext,
    jobId: string,
    row: {
      status: HookRunStatus;
      exitCode: number | null;
      durationMs: number;
      summary: string;
      stdout: string;
      stderr: string;
    },
  ): Promise<void> {
    const updated = await this.runs.finish({
      orgId: context.input.orgId,
      id: jobId,
      status: row.status,
      exitCode: row.exitCode,
      durationMs: row.durationMs,
      gateVerdict: 'not-applied',
      summary: row.summary,
      stdout: row.stdout,
      stderr: row.stderr,
    });
    if (!updated) {
      this.logger.warn(
        { orgId: context.input.orgId, jobId },
        'trigger script run row was already settled before the job finished',
      );
    }
  }
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}
