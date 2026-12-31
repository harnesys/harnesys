// biome-ignore-all lint/style/noExcessiveLinesPerFile: trigger fire orchestration
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { TriggerAgentMode } from '@harnesys/contracts';
import { type ThreadEventNote, type TriggerTaskField } from '@harnesys/studio-shared';
import { AddonException } from '../../../domain/addons/errors.ts';
import { ContributionRegistryPort } from '../../../domain/addons/ports/contribution-registry.port.ts';
import { NotificationDispatchPort } from '../../../domain/addons/ports/notification-dispatch.port.ts';
import type {
  TriggerFireRecordDetails,
  TriggerInstanceRow,
} from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { TriggerFireOutcomeCode } from '../../../domain/addons/run-dispatch.ts';
import { ContentGuardFactoryPort } from '../../../domain/content-guard/content-guard-factory.port.ts';
import { MetricsPort } from '../../../domain/metrics/metrics.port.ts';
import { INBOX_CHANNEL } from '../../../domain/notifications/notification.ts';
import { LocalExecutorPort } from '../../../domain/thread/local-executor.port.ts';
import { ThreadRepositoryPort } from '../../../domain/thread/thread-repository.port.ts';
import { TriggerWorkspacePort } from '../../../domain/thread/trigger-workspace.port.ts';
import { NotificationTargetResolver } from '../../notifications/notification-target.resolver.ts';
import { RunDispatchPort } from '../run-dispatch.port.ts';
import { deliverNotify } from './fire-notify.ts';
import { prepareFire } from './fire-prepare.ts';
import { type FireScriptContext, fireTaskText, scriptContextOf } from './fire-script-context.ts';
import { fireTargetOf, notifyTargetOf } from './fire-target.ts';
import { dispatchTriggerAgent } from './fire-trigger.dispatch.ts';
import { applyTriggerWorkspace, resolveFireSuppression } from './fire-trigger.runtime.ts';
import { RunTriggerScriptsUseCase } from './run-trigger-scripts.use-case.ts';
import { FireWindowTracker } from './trigger-limits.ts';
import { TriggerOnceService } from './trigger-once.service.ts';
import { TriggerScriptJobService } from './trigger-script-job.service.ts';
import type { WorkflowTriggerTarget } from './trigger-target.schema.ts';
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
    private readonly threads?: ThreadRepositoryPort,
    @Inject(ContentGuardFactoryPort)
    private readonly contentGuard?: ContentGuardFactoryPort,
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
    if (
      !(await this.triggers.recordFire(
        resolved.instanceId,
        resolved.runKey,
        now,
        fireJournalDetails(resolved, instance),
      ))
    ) {
      return this.refused(resolved, 'dedup');
    }
    const suppressedReason = await resolveFireSuppression({
      threads: this.threads,
      registry: this.registry,
      tracker: this.tracker,
      once: this.once,
      orgId: resolved.orgId,
      instance,
      isNotify: notifyTarget !== null,
      now,
    });
    if (suppressedReason !== null) {
      return await this.suppressed(resolved, suppressedReason);
    }
    if (await this.blockedByGuard(resolved, instance)) {
      return await this.suppressed(resolved, 'content_guard');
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
          applyTriggerWorkspace({
            logger: this.logger,
            triggerWorkspace: this.triggerWorkspace,
            orgId,
            threadId,
            workspace,
          }),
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

  private async blockedByGuard(
    input: FireTriggerInput,
    instance: TriggerInstanceRow,
  ): Promise<boolean> {
    if (this.contentGuard === undefined) {
      return false;
    }
    const text = triggerEventGuardText(input);
    if (text.trim() === '') {
      return false;
    }
    const target = fireTargetOf(instance);
    const guard = await this.contentGuard.forInbound({
      orgId: input.orgId,
      triggerId: instance.id,
      ...(typeof target.threadId === 'string' ? { threadId: target.threadId } : {}),
      ...(typeof target.agentId === 'string' ? { agentId: target.agentId } : {}),
    });
    if (guard === undefined) {
      return false;
    }
    const result = await guard.screen({
      seam: 'trigger_event',
      text,
      origin: `${instance.addonId}.${instance.triggerId}`,
    });
    return result.action === 'block';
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
      ...(target.workflowVersion === undefined ? {} : { workflowVersion: target.workflowVersion }),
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

  private dispatchAgent(
    context: FireScriptContext,
    text: string,
    cwd: string | null,
  ): Promise<{ outcome: TriggerFireOutcomeCode; runId: string | null }> {
    return dispatchTriggerAgent(
      {
        logger: this.logger,
        dispatch: this.dispatch,
        executor: this.executor,
        scripts: this.scripts,
      },
      context,
      text,
      cwd,
    );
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
}

const FIRE_TITLE_MAX = 200;
const FIRE_SUMMARY_MAX = 600;

function fireJournalDetails(
  input: FireTriggerInput,
  instance: TriggerInstanceRow,
): TriggerFireRecordDetails {
  const rawTitle = compactFireText(input.title);
  const title =
    rawTitle !== '' && rawTitle !== compactFireText(instance.label)
      ? clipFireText(rawTitle, FIRE_TITLE_MAX)
      : null;
  const fields = (input.fields ?? [])
    .filter((field) => field.href === undefined && field.value.trim() !== '')
    .slice(0, 4)
    .map((field) => `${compactFireText(field.label)}: ${compactFireText(field.value)}`);
  const text = compactFireText(input.text);
  const parts = [...fields];
  if (text !== '' && !looksLikeJson(text)) {
    parts.push(text);
  }
  const summary = clipFireText(parts.join(' · '), FIRE_SUMMARY_MAX);
  return { title, summary: summary === '' ? null : summary };
}

function compactFireText(value: string | undefined): string {
  return (value ?? '').replace(/\s+/g, ' ').trim();
}

function clipFireText(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function looksLikeJson(value: string): boolean {
  return (
    (value.startsWith('{') && value.endsWith('}')) || (value.startsWith('[') && value.endsWith(']'))
  );
}

function triggerEventGuardText(input: FireTriggerInput): string {
  const lines: string[] = [];
  if (input.title !== undefined && input.title.trim() !== '') {
    lines.push(input.title);
  }
  for (const field of input.fields ?? []) {
    if (field.label.trim() !== '' || field.value.trim() !== '') {
      lines.push(`${field.label}: ${field.value}`);
    }
  }
  if (input.text !== undefined && input.text.trim() !== '') {
    lines.push(input.text);
  }
  if (input.payload !== undefined) {
    const payload =
      typeof input.payload === 'string' ? input.payload : JSON.stringify(input.payload);
    if (payload !== undefined && payload !== '') {
      lines.push(payload);
    }
  }
  return lines.join('\n');
}
