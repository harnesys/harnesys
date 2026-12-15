import { Inject, Injectable, Logger, type ModuleDestroyHook } from '@harnesys/brix';
import type { TriggerAgentMode } from '@harnesys/contracts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
import { type FireScriptContext, fireTaskText, scriptContextOf } from './fire-script-context.ts';
import { RunTriggerScriptsUseCase } from './run-trigger-scripts.use-case.ts';
import { TriggerScriptJobExecutor } from './trigger-script-job-executor.ts';
import {
  type AgentlessDecision,
  decideAgentless,
  type ScriptResultFacts,
  workspaceMissingOutcome,
} from './trigger-script-policy.ts';

export interface TriggerScriptJobHooks {
  dispatch(
    context: FireScriptContext,
    text: string,
    cwd: string | null,
  ): Promise<{ outcome: TriggerFireOutcomeCode; runId: string | null }>;
  schedulePost(context: FireScriptContext, runId: string | null, cwd: string | null): Promise<void>;
}

export type ScriptJobStart =
  | { kind: 'started' }
  | { kind: 'settled'; outcome: TriggerFireOutcomeCode; runId: string | null }
  | { kind: 'no-scripts' };

interface JobResult {
  outcome: TriggerFireOutcomeCode;
  runId: string | null;
}

interface StartJob {
  kind: 'started';
  jobId: string;
  cwd: string;
}

type StartOutcome = StartJob | { kind: 'unavailable'; decision: AgentlessDecision };

/**
 * Owns the detached side of a scripts-only trigger: `agent: conditional|never`
 * scripts are jobs, so the fire path returns before they settle. The executor
 * keeps the run row; this service decides what the settled result means, runs
 * the post script or escalates, and rewrites the fire journal.
 */
@Injectable()
export class TriggerScriptJobService implements ModuleDestroyHook {
  private readonly logger: Logger;
  private readonly tasks = new Set<Promise<void>>();
  private readonly controllers = new Map<string, Set<AbortController>>();

  constructor(
    private readonly executor: TriggerScriptJobExecutor,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly scripts: RunTriggerScriptsUseCase,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addon-trigger-script-job');
  }

  async run(
    context: FireScriptContext,
    mode: Exclude<TriggerAgentMode, 'always'>,
    hooks: TriggerScriptJobHooks,
  ): Promise<ScriptJobStart> {
    const { input, scripts } = context;
    if (scripts?.pre === undefined) {
      return { kind: 'no-scripts' };
    }
    const started = await this.startJob(context, mode);
    if (started.kind === 'unavailable') {
      const settled = await this.applyDecision(context, started.decision, null, hooks);
      return { kind: 'settled', ...settled };
    }
    const controller = new AbortController();
    const key = jobKey(input.orgId, input.instanceId);
    const active = this.controllers.get(key) ?? new Set<AbortController>();
    active.add(controller);
    this.controllers.set(key, active);
    const task = this.complete(context, mode, started, controller.signal, hooks)
      .then((result) => this.settleFire(context, result.outcome, result.runId))
      .catch((error: unknown) => this.fail(context, started.jobId, error))
      .finally(() => {
        active.delete(controller);
        if (active.size === 0) {
          this.controllers.delete(key);
        }
        this.tasks.delete(task);
      });
    this.tasks.add(task);
    return { kind: 'started' };
  }

  /** Aborts every detached job of one instance (disable, archive, delete). */
  cancelInstance(orgId: string, instanceId: string): void {
    const key = jobKey(orgId, instanceId);
    const controllers = this.controllers.get(key);
    if (controllers === undefined) {
      return;
    }
    for (const controller of controllers) {
      controller.abort();
    }
    this.controllers.delete(key);
  }

  /** Waits for the detached jobs that are running right now. */
  async drain(): Promise<void> {
    await Promise.allSettled([...this.tasks]);
  }

  async onModuleDestroy(): Promise<void> {
    for (const controllers of this.controllers.values()) {
      for (const controller of controllers) {
        controller.abort();
      }
    }
    await this.drain();
  }

  async interruptRunning(orgId: string, finishedAt: string, startedBefore: string): Promise<void> {
    await this.executor.interruptRunning(orgId, finishedAt, startedBefore);
  }

  private async startJob(
    context: FireScriptContext,
    mode: Exclude<TriggerAgentMode, 'always'>,
  ): Promise<StartOutcome> {
    const { input, scripts } = context;
    const pre = scripts?.pre;
    if (pre === undefined) {
      throw new Error('trigger script job started without a pre script');
    }
    const cwd = await this.scripts.resolveCwd({
      orgId: input.orgId,
      ...(context.threadId === undefined ? {} : { threadId: context.threadId }),
      ...(context.workspace === undefined ? {} : { workspace: context.workspace }),
    });
    if (cwd === null) {
      const missing = workspaceMissingOutcome(pre);
      if (mode === 'never' && missing.kind === 'skip' && missing.status === 'skipped') {
        await this.executor.recordUnavailable(
          context,
          'job script skipped: workspace unavailable',
          'skipped',
        );
        return { kind: 'unavailable', decision: { kind: 'quiet', runStatus: 'cancelled' } };
      }
      const decision = decideAgentless({
        mode,
        ...(scripts?.escalate === undefined ? {} : { escalate: scripts.escalate }),
        result: workspaceUnavailableFacts(),
      });
      await this.executor.recordUnavailable(context, 'job script failed: workspace unavailable');
      return { kind: 'unavailable', decision };
    }
    const jobId = await this.executor.startRow(context, cwd);
    return { kind: 'started', jobId, cwd };
  }

  private async complete(
    context: FireScriptContext,
    mode: Exclude<TriggerAgentMode, 'always'>,
    started: StartJob,
    signal: AbortSignal,
    hooks: TriggerScriptJobHooks,
  ): Promise<JobResult> {
    const { scripts } = context;
    const pre = scripts?.pre;
    if (pre === undefined) {
      return { outcome: 'script-only', runId: null };
    }
    const result = await this.executor.execute(
      context,
      pre.script,
      started.jobId,
      started.cwd,
      signal,
    );
    const decision = decideAgentless({
      mode,
      ...(scripts?.escalate === undefined ? {} : { escalate: scripts.escalate }),
      result,
    });
    return await this.applyDecision(context, decision, started.cwd, hooks);
  }

  private async fail(context: FireScriptContext, jobId: string, error: unknown): Promise<void> {
    const message = errorMessage(error);
    this.logger.error(
      { orgId: context.input.orgId, instanceId: context.input.instanceId, jobId, error: message },
      'trigger script job failed',
    );
    try {
      await this.executor.failRow(context, jobId, Date.now(), message);
    } catch (finishError) {
      this.logger.warn(
        { orgId: context.input.orgId, jobId, error: errorMessage(finishError) },
        'trigger script failed row could not be settled',
      );
    }
    await this.settleFire(context, 'failed', null);
  }

  private async applyDecision(
    context: FireScriptContext,
    decision: AgentlessDecision,
    cwd: string | null,
    hooks: TriggerScriptJobHooks,
  ): Promise<JobResult> {
    const { input, instance, scripts } = context;
    if (decision.kind === 'quiet') {
      if (scripts?.post !== undefined) {
        await this.scripts.runPostNow({
          context: scriptContextOf(context),
          post: scripts.post,
          cwd,
          runStatus: decision.runStatus,
        });
      }
      this.logger.info(
        { orgId: input.orgId, instanceId: input.instanceId, runStatus: decision.runStatus },
        'trigger script job finished',
      );
      return { outcome: 'script-only', runId: null };
    }
    if ((await this.triggers.find(input.orgId, input.instanceId)) === null) {
      this.logger.warn(
        { orgId: input.orgId, instanceId: input.instanceId },
        'trigger script job dropped: instance removed before escalation',
      );
      return { outcome: 'script-only', runId: null };
    }
    const text = fireTaskText(input, instance, context.firedAt, decision.note);
    const { outcome, runId } = await hooks.dispatch(context, text, cwd);
    await hooks.schedulePost(context, runId, cwd);
    this.logger.info(
      { orgId: input.orgId, instanceId: input.instanceId, outcome, runId },
      'trigger script job escalated',
    );
    return { outcome, runId };
  }

  private async settleFire(
    context: FireScriptContext,
    outcome: TriggerFireOutcomeCode,
    runId: string | null,
  ): Promise<void> {
    try {
      await this.triggers.completeFire({
        orgId: context.input.orgId,
        instanceId: context.input.instanceId,
        runKey: context.input.runKey,
        outcome,
        ...(runId === null ? {} : { runId }),
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId: context.input.orgId,
          instanceId: context.input.instanceId,
          error: errorMessage(error),
        },
        'trigger fire outcome could not be settled',
      );
    }
  }
}

function jobKey(orgId: string, instanceId: string): string {
  return `${orgId}\u0000${instanceId}`;
}

function workspaceUnavailableFacts(): ScriptResultFacts {
  return {
    exitCode: null,
    stdout: '',
    stderr: '',
    timedOut: false,
    aborted: false,
    spawnError: 'workspace unavailable',
  };
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}
