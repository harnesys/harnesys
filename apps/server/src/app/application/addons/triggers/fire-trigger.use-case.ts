import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { TriggerAgentMode, WorkspaceRef } from '@harnesys/contracts';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import {
  type ThreadEventNote,
  TRIGGER_HUMAN_ORIGIN,
  type TriggerTaskField,
} from '@harnesys/studio-shared';
import { AddonException } from '../../../domain/addons/errors.ts';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
} from '../../../domain/addons/platform-trigger.ts';
import { ContributionRegistryPort } from '../../../domain/addons/ports/contribution-registry.port.ts';
import { NotificationDispatchPort } from '../../../domain/addons/ports/notification-dispatch.port.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
import { MetricsPort } from '../../../domain/metrics/metrics.port.ts';
import { INBOX_CHANNEL } from '../../../domain/notifications/notification.ts';
import { SourcePathUnavailableException } from '../../../domain/source/source-path.error.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { NotificationTargetResolver } from '../../notifications/notification-target.resolver.ts';
import { RunDispatchPort } from '../run-dispatch.port.ts';
import { deliverNotify } from './fire-notify.ts';
import { prepareFire } from './fire-prepare.ts';
import { type FireScriptContext, fireTaskText, scriptContextOf } from './fire-script-context.ts';
import { notifyTargetOf } from './fire-target.ts';
import { RunTriggerScriptsUseCase } from './run-trigger-scripts.use-case.ts';
import type { WorkflowTriggerTarget } from './trigger-target.schema.ts';
import { FireWindowTracker, type TriggerLimits } from './trigger-limits.ts';
import { TriggerOnceService } from './trigger-once.service.ts';
import { TriggerScriptJobService } from './trigger-script-job.service.ts';
import {
  resolveWorkflowInputs,
  UnavailableWorkflowTriggerStartAdapter,
  type WorkflowTriggerFireContext,
  WorkflowTriggerStartPort,
  workflowTriggerIdempotencyKey,
  workflowTriggerOriginOf,
  workflowTriggerOriginRef,
} from './workflow-target.ts';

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
    private readonly scriptJobs: TriggerScriptJobService,
    private readonly executor: LocalExecutorPort,
    private readonly notify: NotificationDispatchPort,
    private readonly notificationTargets: NotificationTargetResolver,
    private readonly once: TriggerOnceService,
    @Inject(Logger) logger: Logger,
    private readonly workflow: WorkflowTriggerStartPort = new UnavailableWorkflowTriggerStartAdapter(),
  ) {
    this.logger = logger.child('addons-fire-trigger');
  }

  async execute(input: FireTriggerInput): Promise<FireTriggerResult> {
    const instance = await this.triggers.find(input.orgId, input.instanceId);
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
    const resolved = { ...input, instanceId: instance.id };
    if (instance.archivedAt !== null) {
      return this.refused(resolved, 'archived');
    }
    if (!instance.enabled) {
      return this.refused(resolved, 'disabled');
    }
    const notifyTarget = notifyTargetOf(instance);
    const inboxRecipients =
      notifyTarget !== null && notifyTarget.channel === INBOX_CHANNEL
        ? await this.notificationTargets.resolve(resolved.orgId, notifyTarget.recipient)
        : null;
    const now = Date.now();
    if (!(await this.triggers.recordFire(resolved.instanceId, resolved.runKey, now))) {
      return this.refused(resolved, 'dedup');
    }
    const limits = this.limitsOf(resolved.orgId, instance);
    if (!this.tracker.allow(resolved.instanceId, limits, now)) {
      return await this.suppressed(resolved, 'limits');
    }
    if (instance.once && !(await this.once.claim(instance))) {
      return await this.suppressed(resolved, 'already-fired');
    }
    if (notifyTarget !== null) {
      const outcome = await deliverNotify(this.notify, {
        input: resolved,
        instance,
        target: notifyTarget,
        now,
        recipients: inboxRecipients,
      });
      return await this.finish(resolved, outcome);
    }
    const prepared = await prepareFire({
      resolved,
      instance,
      now,
      deps: {
        applyWorkspace: (orgId, threadId, workspace) =>
          this.applyWorkspace(orgId, threadId, workspace),
        warnScripts: (reason) =>
          this.logger.warn(
            { orgId: resolved.orgId, instanceId: resolved.instanceId, reason },
            'stored trigger scripts rejected; firing without them',
          ),
      },
    });
    if (prepared.kind === 'suppressed') {
      return await this.suppressed(resolved, prepared.reason);
    }
    if (prepared.kind === 'workflow') {
      return await this.fireWorkflow(resolved, instance, prepared.target, now);
    }
    if (prepared.mode === 'always') {
      return await this.fireWithAgent(prepared.context);
    }
    return await this.fireScriptRun(prepared.context, prepared.mode);
  }

  private async fireWorkflow(
    input: FireTriggerInput,
    instance: TriggerInstanceRow,
    target: WorkflowTriggerTarget,
    now: number,
  ): Promise<FireTriggerResult> {
    const origin = workflowTriggerOriginOf(instance.addonId, instance.triggerId);
    const trigger: WorkflowTriggerFireContext = {
      addonId: input.addonId,
      triggerId: instance.triggerId,
      instanceId: input.instanceId,
      label: instance.label,
      runKey: input.runKey,
      firedAt: new Date(now).toISOString(),
      ...(input.title === undefined ? {} : { title: input.title }),
      ...(input.text === undefined ? {} : { text: input.text }),
      ...(input.fields === undefined ? {} : { fields: input.fields }),
      ...(input.payload === undefined ? {} : { payload: input.payload }),
    };
    const started = await this.workflow.start({
      orgId: input.orgId,
      workflowId: target.workflowId,
      ...(target.workflowVersion === undefined
        ? {}
        : { workflowVersion: target.workflowVersion }),
      inputs: resolveWorkflowInputs(target.args, trigger),
      origin,
      originRef: workflowTriggerOriginRef({
        addonId: input.addonId,
        triggerId: instance.triggerId,
        instanceId: input.instanceId,
        runKey: input.runKey,
        origin,
      }),
      idempotencyKey: workflowTriggerIdempotencyKey(input.instanceId, input.runKey),
      actorUserId: instance.createdByUserId,
      trigger,
    });
    return await this.finish(input, 'fired', started.runId);
  }

  private async fireWithAgent(context: FireScriptContext): Promise<FireTriggerResult> {
    const { input } = context;
    const pre = await this.runPreScript(context);
    if (pre.blocked !== undefined) {
      return await this.suppressed(input, pre.blocked);
    }
    const text = fireTaskText(input, context.instance, context.firedAt, pre.note);
    const { outcome, runId } = await this.dispatchAgent(context, text, pre.cwd);
    await this.schedulePost(context, runId, pre.cwd);
    return await this.finish(input, outcome, runId);
  }

  private async fireScriptRun(
    context: FireScriptContext,
    mode: Exclude<TriggerAgentMode, 'always'>,
  ): Promise<FireTriggerResult> {
    const { input } = context;
    const started = await this.scriptJobs.run(context, mode, {
      dispatch: (jobContext, text, cwd) => this.dispatchAgent(jobContext, text, cwd),
      schedulePost: (jobContext, runId, cwd) => this.schedulePost(jobContext, runId, cwd),
    });
    if (started.kind === 'no-scripts') {
      return await this.suppressed(input, 'no-scripts');
    }
    if (started.kind === 'settled') {
      return await this.finish(input, started.outcome, started.runId);
    }
    return await this.finish(input, 'script-running');
  }

  private async dispatchAgent(
    context: FireScriptContext,
    text: string,
    cwd: string | null,
  ): Promise<{ outcome: TriggerFireOutcomeCode; runId: string | null }> {
    const { input, instance, target } = context;
    const threadId = context.threadId;
    if (threadId === undefined) {
      this.logger.warn(
        { orgId: input.orgId, instanceId: input.instanceId, runKey: input.runKey },
        'agent dispatch skipped: trigger target has no thread',
      );
      return { outcome: 'failed', runId: null };
    }
    const dispatched = await this.dispatch.dispatch({
      orgId: input.orgId,
      threadId,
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
      threadId,
      text,
      targetAgentIds: [target.agentId],
      origin: TRIGGER_HUMAN_ORIGIN,
      clientEventId: `trigger-fire:${input.instanceId}:${input.runKey}`,
      threadScoped: true,
      ...(target.modeId === undefined ? {} : { mode: target.modeId }),
    });
    const itemId = enqueued.itemIds[0];
    if (context.scripts?.post !== undefined && itemId !== undefined) {
      const postCwd =
        cwd ?? (await this.scripts.resolveCwd({ orgId: input.orgId, threadId: threadId }));
      await this.scripts.registerDeferredPost({
        itemId,
        context: scriptContextOf(context),
        post: context.scripts.post,
        cwd: postCwd,
      });
    }
    return { outcome: 'queued', runId: null };
  }

  private async finish(
    input: FireTriggerInput,
    outcome: TriggerFireOutcomeCode,
    runId?: string | null,
  ): Promise<FireTriggerResult> {
    await this.triggers.completeFire({
      orgId: input.orgId,
      instanceId: input.instanceId,
      runKey: input.runKey,
      outcome,
      runId: runId ?? undefined,
    });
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
  ): Promise<{ blocked?: string; cwd: string | null; note?: ThreadEventNote }> {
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

  private async schedulePost(
    context: FireScriptContext,
    runId: string | null,
    cwd: string | null,
  ): Promise<void> {
    const { input, scripts } = context;
    if (runId === null || scripts?.post === undefined) {
      return;
    }
    const postCwd =
      cwd ?? (await this.scripts.resolveCwd({ orgId: input.orgId, threadId: context.threadId }));
    await this.scripts.registerPost({
      context: scriptContextOf(context),
      post: scripts.post,
      runId,
      cwd: postCwd,
    });
  }

  private async suppressed(input: FireTriggerInput, reason: string): Promise<FireTriggerResult> {
    await this.triggers.completeFire({
      orgId: input.orgId,
      instanceId: input.instanceId,
      runKey: input.runKey,
      outcome: 'suppressed',
      reason,
    });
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

  private async applyWorkspace(
    orgId: string,
    threadId: string,
    workspace: WorkspaceRef,
  ): Promise<void> {
    try {
      await this.triggerWorkspace.apply({ orgId, threadId, workspace });
    } catch (error) {
      if (error instanceof SourcePathUnavailableException) {
        throw error;
      }
      this.logger.warn(
        { orgId, threadId, error: error instanceof Error ? error.message : String(error) },
        'trigger workspace apply failed, keeping the current thread binding',
      );
    }
  }
  private limitsOf(orgId: string, instance: TriggerInstanceRow): TriggerLimits {
    if (instance.addonId === PLATFORM_TRIGGER_OWNER) {
      return PLATFORM_SUBSCRIPTION_DESCRIPTOR.limits ?? NO_LIMITS;
    }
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
