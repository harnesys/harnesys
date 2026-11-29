import { Inject, Injectable, Logger } from '@harnesys/brix';
import { type TriggerAgentMode, type TriggerScripts, type WorkspaceRef } from '@harnesys/contracts';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import {
  TRIGGER_HUMAN_ORIGIN,
  type TriggerTaskField,
  triggerTaskText,
} from '@harnesys/studio-shared';
import { AddonException } from '../../../domain/addons/errors.ts';
import { ContributionRegistryPort } from '../../../domain/addons/ports/contribution-registry.port.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
import { MetricsPort } from '../../../domain/metrics/metrics.port.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { RunDispatchPort } from '../run-dispatch.port.ts';
import { type FireTarget, fireScriptsOf, fireTargetOf } from './fire-target.ts';
import {
  RunTriggerScriptsUseCase,
  type TriggerScriptContext,
} from './run-trigger-scripts.use-case.ts';
import { FireWindowTracker, type TriggerLimits } from './trigger-limits.ts';

export interface FireTriggerInput {
  orgId: string;
  addonId: string;
  instanceId: string;
  runKey: string;
  text?: string;
  title?: string;
  fields?: TriggerTaskField[];
  payload?: unknown;
  correlationId?: string;
}

export interface FireTriggerResult {
  outcome: TriggerFireOutcomeCode;
  runId?: string | null;
}

interface FireScriptContext {
  input: FireTriggerInput;
  instance: TriggerInstanceRow;
  target: FireTarget;
  threadId: string;
  scripts: TriggerScripts | undefined;
  firedAt: string;
  now: number;
}

const NO_LIMITS: TriggerLimits = {};

@Injectable()
export class FireTriggerUseCase {
  private readonly logger: Logger;

  constructor(
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly registry: ContributionRegistryPort,
    private readonly dispatch: RunDispatchPort,
    private readonly tracker: FireWindowTracker,
    private readonly metrics: MetricsPort,
    private readonly triggerWorkspace: TriggerWorkspacePort,
    private readonly scripts: RunTriggerScriptsUseCase,
    private readonly executor: LocalExecutorPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addons-fire-trigger');
  }

  async execute(input: FireTriggerInput): Promise<FireTriggerResult> {
    const instance = this.triggers.find(input.orgId, input.instanceId);
    if (!instance) {
      throw new AddonException('not_found', 404, `Trigger instance not found: ${input.instanceId}`);
    }
    if (instance.addonId !== input.addonId) {
      throw new AddonException(
        'permission_denied',
        403,
        'Trigger instance belongs to another addon',
      );
    }
    if (!instance.enabled) {
      return this.refused(input, 'disabled');
    }
    const now = Date.now();
    if (!this.triggers.recordFire(input.instanceId, input.runKey, now)) {
      return this.refused(input, 'dedup');
    }
    const target = fireTargetOf(instance);
    if (!target.threadId) {
      return this.suppressed(input, 'no_target');
    }
    if (target.workspace !== undefined) {
      this.applyWorkspace(input.orgId, target.threadId, target.workspace);
    }
    const scripts = fireScriptsOf(target.scripts);
    const context: FireScriptContext = {
      input,
      instance,
      target,
      threadId: target.threadId,
      scripts,
      firedAt: new Date(now).toISOString(),
      now,
    };
    const mode = scripts?.agent ?? 'always';
    if (mode === 'always') {
      return await this.fireWithAgent(context);
    }
    return await this.fireScriptRun(context, mode);
  }

  private async fireWithAgent(context: FireScriptContext): Promise<FireTriggerResult> {
    const { input } = context;
    const pre = await this.runPreScript(context);
    if (pre.blocked !== undefined) {
      return this.suppressed(input, pre.blocked);
    }
    const limits = this.limitsOf(input.orgId, context.instance);
    if (!this.tracker.allow(input.instanceId, limits, context.now)) {
      return this.suppressed(input, 'limits');
    }
    const text = this.textOf(input, context.instance);
    const { outcome, runId } = await this.dispatchAgent(
      context,
      pre.note === undefined ? text : `${text}\n\n${pre.note}`,
      pre.cwd,
    );
    this.schedulePost(context, runId, pre.cwd);
    return this.finish(input, outcome, runId);
  }

  private async fireScriptRun(
    context: FireScriptContext,
    mode: Exclude<TriggerAgentMode, 'always'>,
  ): Promise<FireTriggerResult> {
    const { input, instance, scripts } = context;
    if (scripts?.pre === undefined) {
      return this.suppressed(input, 'no-scripts');
    }
    const scriptContext = scriptContextOf(context);
    const job = await this.scripts.runJob({
      ...scriptContext,
      pre: scripts.pre,
      mode,
      ...(scripts.escalate === undefined ? {} : { escalate: scripts.escalate }),
    });
    if (job.decision.kind === 'quiet') {
      if (scripts.post !== undefined) {
        this.scripts.runPostNow({
          context: scriptContext,
          post: scripts.post,
          cwd: job.cwd,
          runStatus: job.decision.runStatus,
        });
      }
      return this.finish(input, 'script-only');
    }
    const limits = this.limitsOf(input.orgId, instance);
    if (!this.tracker.allow(input.instanceId, limits, context.now)) {
      return this.suppressed(input, 'limits');
    }
    const text = this.textOf(input, instance);
    const { outcome, runId } = await this.dispatchAgent(
      context,
      job.decision.note === undefined ? text : `${text}\n\n${job.decision.note}`,
      job.cwd,
    );
    this.schedulePost(context, runId, job.cwd);
    return this.finish(input, outcome, runId);
  }

  private async dispatchAgent(
    context: FireScriptContext,
    text: string,
    cwd: string | null,
  ): Promise<{ outcome: TriggerFireOutcomeCode; runId: string | null }> {
    const { input, instance, target } = context;
    const dispatched = await this.dispatch.dispatch({
      orgId: input.orgId,
      threadId: context.threadId,
      agentId: target.agentId ?? '',
      text,
      origin: TRIGGER_HUMAN_ORIGIN,
      runKey: input.runKey,
      correlationId: input.correlationId,
      ...(target.modeId === undefined ? {} : { mode: target.modeId }),
      ...(input.payload === undefined ? {} : { payload: input.payload }),
      actorUserId: instance.createdByUserId,
    });
    if (dispatched.outcome !== 'busy') {
      return dispatched;
    }
    if (!target.agentId) {
      this.logger.warn(
        { orgId: input.orgId, instanceId: input.instanceId, runKey: input.runKey },
        'busy trigger fire cannot be queued: target agent is missing',
      );
      return { outcome: 'failed', runId: null };
    }
    const enqueued = await this.executor.enqueueThreadMessage(input.orgId, {
      threadId: context.threadId,
      text,
      targetAgentIds: [target.agentId],
      origin: TRIGGER_HUMAN_ORIGIN,
      clientEventId: `trigger-fire:${input.instanceId}:${input.runKey}`,
      threadScoped: true,
      ...(target.modeId === undefined ? {} : { mode: target.modeId }),
    });
    const itemId = enqueued.itemIds[0];
    if (context.scripts?.post !== undefined && itemId !== undefined) {
      this.scripts.registerDeferredPost({
        itemId,
        context: scriptContextOf(context),
        post: context.scripts.post,
        cwd: cwd ?? this.scripts.resolveCwd({ orgId: input.orgId, threadId: context.threadId }),
      });
    }
    return { outcome: 'queued', runId: null };
  }

  private finish(
    input: FireTriggerInput,
    outcome: TriggerFireOutcomeCode,
    runId?: string | null,
  ): FireTriggerResult {
    this.triggers.completeFire(
      input.orgId,
      input.instanceId,
      input.runKey,
      outcome,
      undefined,
      runId ?? undefined,
    );
    this.metrics.increment('addon.trigger.fire', {
      orgId: input.orgId,
      addonId: input.addonId,
      outcome,
    });
    this.logger.info(
      { orgId: input.orgId, instanceId: input.instanceId, runKey: input.runKey, outcome },
      'trigger fired',
    );
    return runId === undefined ? { outcome } : { outcome, runId };
  }

  private async runPreScript(
    context: FireScriptContext,
  ): Promise<{ blocked?: string; cwd: string | null; note?: string }> {
    const { scripts } = context;
    if (scripts?.pre === undefined) {
      return { cwd: null };
    }
    const pre = await this.scripts.runPre({
      ...scriptContextOf(context),
      pre: scripts.pre,
    });
    if (!pre.proceed) {
      return { blocked: pre.reason ?? 'script-failed', cwd: pre.cwd };
    }
    return { cwd: pre.cwd, ...(pre.note === undefined ? {} : { note: pre.note }) };
  }

  private schedulePost(context: FireScriptContext, runId: string | null, cwd: string | null): void {
    const { input, scripts } = context;
    if (runId === null || scripts?.post === undefined) {
      return;
    }
    this.scripts.registerPost({
      context: scriptContextOf(context),
      post: scripts.post,
      runId,
      cwd: cwd ?? this.scripts.resolveCwd({ orgId: input.orgId, threadId: context.threadId }),
    });
  }

  private textOf(input: FireTriggerInput, instance: TriggerInstanceRow): string {
    return triggerTaskText({
      addonId: input.addonId,
      triggerId: instance.triggerId,
      label: instance.label,
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.text === undefined ? {} : { text: input.text }),
      ...(input.fields === undefined ? {} : { fields: input.fields }),
      instructions: instance.instructions,
    });
  }

  private suppressed(input: FireTriggerInput, reason: string): FireTriggerResult {
    this.triggers.completeFire(input.orgId, input.instanceId, input.runKey, 'suppressed', reason);
    return this.countSuppressed(input, reason);
  }

  private refused(input: FireTriggerInput, reason: string): FireTriggerResult {
    return this.countSuppressed(input, reason);
  }

  private countSuppressed(input: FireTriggerInput, reason: string): FireTriggerResult {
    this.metrics.increment('addon.trigger.fire', {
      orgId: input.orgId,
      addonId: input.addonId,
      outcome: 'suppressed',
    });
    this.logger.debug(
      { instanceId: input.instanceId, runKey: input.runKey, reason },
      'trigger fire suppressed',
    );
    return { outcome: 'suppressed' };
  }

  private applyWorkspace(orgId: string, threadId: string, workspace: WorkspaceRef): void {
    try {
      this.triggerWorkspace.apply({ orgId, threadId, workspace });
    } catch (error) {
      this.logger.warn(
        { orgId, threadId, error: error instanceof Error ? error.message : String(error) },
        'trigger workspace apply failed, keeping the current thread binding',
      );
    }
  }

  private limitsOf(orgId: string, instance: TriggerInstanceRow): TriggerLimits {
    const record = this.registry
      .contributions(orgId, 'trigger')
      .find((entry) => entry.descriptor.kind === instance.triggerId);
    if (!record) {
      return NO_LIMITS;
    }
    const parsed = TriggerDescriptorSchema.pick({ limits: true }).safeParse(record.descriptor);
    return parsed.success ? (parsed.data.limits ?? NO_LIMITS) : NO_LIMITS;
  }
}

function scriptContextOf(context: FireScriptContext): TriggerScriptContext {
  const { input, instance, target, firedAt } = context;
  return {
    orgId: input.orgId,
    addonId: input.addonId,
    instanceId: input.instanceId,
    triggerId: instance.triggerId,
    threadId: context.threadId,
    agentId: target.agentId ?? '',
    ...(input.payload === undefined ? {} : { payload: input.payload }),
    firedAt,
  };
}
