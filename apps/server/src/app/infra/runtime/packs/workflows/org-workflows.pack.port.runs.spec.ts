import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { WorkflowPackError } from 'harnesys';
import {
  agentSpec,
  minimalSpec,
} from '../../../workflows/definitions/workflow-sql.test-fixtures.ts';
import {
  createPublished,
  ORG_ID,
  registerRuntimeWorkflow,
  SCOPE,
  setup,
  startRun,
  type TestContext,
  THREAD_ID,
} from './org-workflows.pack.port.fixtures.ts';

let ctx: TestContext;

beforeEach(() => {
  ctx = setup();
});

afterEach(() => {
  ctx.close();
});

describe('OrgWorkflowsPackPort runs and control', () => {
  test('startRun uses published version, thread origin and agent actor initiator', async () => {
    const created = await createPublished(ctx, 'Audit', 'audit', agentSpec());
    registerRuntimeWorkflow(ctx, {
      workflowId: created.workflowId,
      versionId: created.versionId,
      spec: created.spec,
      name: 'Audit',
    });
    const started = await ctx.port.startRun(SCOPE, {
      workflowId: created.workflowId,
      versionId: created.versionId,
      inputs: {},
      origin: 'thread',
      originRef: { threadId: THREAD_ID },
      idempotencyKey: 'run-key-1',
      confirm: true,
    });
    expect(started.run.status).toBe('queued');
    expect(started.run.origin).toBe('thread');
    expect(started.run.originRef).toEqual({ threadId: THREAD_ID });
    expect(started.run.initiator?.id).toBe('actor-agent-1');
    expect(started.run.initiator?.kind).toBe('agent');
    expect(started.run.definitionName).toBe('Audit');

    const detail = await ctx.port.getRun(SCOPE, started.run.id);
    expect(detail.run.id).toBe(started.run.id);
    expect(detail.steps).toEqual([]);
    expect(detail.humanTasks).toEqual([]);

    const replayed = await ctx.port.startRun(SCOPE, {
      workflowId: created.workflowId,
      versionId: created.versionId,
      inputs: {},
      idempotencyKey: 'run-key-1',
    });
    expect(replayed.run.id).toBe(started.run.id);

    await expect(
      ctx.port.startRun(SCOPE, { workflowId: crypto.randomUUID(), inputs: {} }),
    ).rejects.toMatchObject({ code: 'workflow_not_found' });

    const draftOnly = await ctx.port.createWorkflow(SCOPE, {
      name: 'Draft only',
      slug: 'draft-only',
      spec: minimalSpec(),
    });
    ctx.runtime.registerWorkflow(draftOnly.definition.id, minimalSpec(), { active: false });
    await expect(
      ctx.port.startRun(SCOPE, { workflowId: draftOnly.definition.id, inputs: {} }),
    ).rejects.toMatchObject({ code: 'version_not_published' });
  });

  test('startRun requires confirm:true when preflight requires confirmation and forwards confirm', async () => {
    const created = await createPublished(ctx, 'Audit', 'audit', agentSpec());
    registerRuntimeWorkflow(ctx, {
      workflowId: created.workflowId,
      versionId: created.versionId,
      spec: created.spec,
      name: 'Audit',
    });
    const body = {
      workflowId: created.workflowId,
      versionId: created.versionId,
      inputs: {},
      origin: 'thread' as const,
      originRef: { threadId: THREAD_ID },
      idempotencyKey: 'confirm-key-1',
    };

    const denied = await ctx.port.startRun(SCOPE, body).catch((error: unknown) => error);
    expect(denied).toBeInstanceOf(WorkflowPackError);
    const packError = denied as WorkflowPackError;
    expect(packError.code).toBe('confirmation_required');
    expect(packError.message).toContain('requires explicit confirmation');
    expect(packError.action).toContain('confirm: true');
    expect(packError.action).toContain('user');
    expect(packError.details).toMatchObject({
      code: 'confirmation_required',
      workflowId: created.workflowId,
      confirmationRequired: true,
    });
    const details = packError.details as Record<string, unknown>;
    expect(details.steps).toBeDefined();
    expect(details.agentCalls).toBeDefined();
    expect(Array.isArray(details.scripts)).toBe(true);
    expect(Array.isArray(details.warnings)).toBe(true);

    await expect(ctx.port.startRun(SCOPE, { ...body, confirm: false })).rejects.toMatchObject({
      code: 'confirmation_required',
    });
    const runsBeforeConfirm = await ctx.runtime.listRuns.execute({
      orgId: ORG_ID,
      query: { limit: 50 },
    });
    expect(runsBeforeConfirm.items).toHaveLength(0);

    const started = await ctx.port.startRun(SCOPE, { ...body, confirm: true });
    expect(started.run.status).toBe('queued');
    expect(started.run.definitionId).toBe(created.workflowId);
  });

  test('startRun maps workflowsEnabled=false to policy_denied', async () => {
    const created = await createPublished(ctx, 'Audit', 'audit', agentSpec());
    registerRuntimeWorkflow(ctx, {
      workflowId: created.workflowId,
      versionId: created.versionId,
      spec: created.spec,
      name: 'Audit',
    });
    ctx.runtime.settings.set({ workflowsEnabled: false });

    const denied = await ctx.port
      .startRun(SCOPE, {
        workflowId: created.workflowId,
        versionId: created.versionId,
        inputs: {},
        origin: 'thread',
        originRef: { threadId: THREAD_ID },
        idempotencyKey: 'disabled-key-1',
        confirm: true,
      })
      .catch((error: unknown) => error);
    expect(denied).toBeInstanceOf(WorkflowPackError);
    const packError = denied as WorkflowPackError;
    expect(packError.code).toBe('policy_denied');
    expect(packError.message).toContain('workflows are disabled');
    expect(packError.details).toMatchObject({
      code: 'policy_denied',
      setting: 'workflowsEnabled',
      workflowId: created.workflowId,
    });
  });

  test('events paginate by seq and unknown runs return workflow_run_not_found', async () => {
    const started = await startRun(ctx);
    const events = await ctx.port.listRunEvents(SCOPE, started.runId, { fromSeq: 0, limit: 1 });
    expect(events.events.map((event) => event.type)).toEqual(['run.queued']);
    expect(events.latestSeq).toBeGreaterThan(0);
    expect(events.nextFromSeq).toBeNull();

    await ctx.port.controlRun(SCOPE, started.runId, { action: 'pause', reason: 'hold' });
    const after = await ctx.port.listRunEvents(SCOPE, started.runId, {
      fromSeq: events.events[0]?.seq ?? 0,
      limit: 10,
    });
    expect(after.events.map((event) => event.type)).toContain('run.paused');
    expect(after.latestSeq).toBeGreaterThan(events.latestSeq);

    await expect(
      ctx.port.listRunEvents(SCOPE, crypto.randomUUID(), { fromSeq: 0 }),
    ).rejects.toMatchObject({ code: 'workflow_run_not_found' });
  });

  test('control pause/resume and invalid-state mapping', async () => {
    const started = await startRun(ctx);
    const paused = await ctx.port.controlRun(SCOPE, started.runId, {
      action: 'pause',
      reason: 'hold',
    });
    expect(paused.run.status).toBe('paused');
    const resumed = await ctx.port.controlRun(SCOPE, started.runId, { action: 'resume' });
    expect(resumed.run.status).toBe('queued');

    await ctx.runtime.runs.update(SCOPE.orgId, started.runId, {
      status: 'completed',
      outcome: 'completed',
      settledAt: '2026-01-01T00:00:00.000Z',
    });
    await expect(
      ctx.port.controlRun(SCOPE, started.runId, { action: 'pause' }),
    ).rejects.toMatchObject({ code: 'workflow_invalid_state' });
    await expect(ctx.port.getRun(SCOPE, crypto.randomUUID())).rejects.toMatchObject({
      code: 'workflow_run_not_found',
    });
  });

  test('retryStep requires idempotencyKey for indeterminate steps and retries with one', async () => {
    const started = await startRun(ctx);
    const now = '2026-01-01T00:00:00.000Z';
    await ctx.runtime.steps.insert({
      id: crypto.randomUUID(),
      runId: started.runId,
      pathKey: 'root/agent:ask',
      nodeId: 'ask',
      nodeType: 'agent',
      status: 'indeterminate',
      currentAttempt: 1,
      inputHash: 'hash',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: null,
    });
    await expect(
      ctx.port.retryStep(SCOPE, started.runId, 'root/agent:ask', { reason: 'retry' }),
    ).rejects.toMatchObject({ code: 'workflow_idempotency_required' });
    await expect(
      ctx.port.retryStep(SCOPE, started.runId, 'root/missing', { idempotencyKey: 'key' }),
    ).rejects.toMatchObject({ code: 'workflow_step_not_found' });

    const retried = await ctx.port.retryStep(SCOPE, started.runId, 'root/agent:ask', {
      idempotencyKey: 'step-retry-1',
      reason: 'retry explicitly',
    });
    expect(retried.step.pathKey).toBe('root/agent:ask');
    expect(retried.step.status).toBe('queued');
    expect(retried.run.status).toBe('queued');
  });

  test('maps completed step and terminal run restart refusals to workflow_step_not_retryable', async () => {
    const started = await startRun(ctx);
    const now = '2026-01-01T00:00:00.000Z';
    await ctx.runtime.steps.insert({
      id: crypto.randomUUID(),
      runId: started.runId,
      pathKey: 'root/agent:ask',
      nodeId: 'ask',
      nodeType: 'agent',
      status: 'ok',
      currentAttempt: 1,
      inputHash: 'hash',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: now,
    });
    await ctx.runtime.runs.update(SCOPE.orgId, started.runId, {
      status: 'completed',
      outcome: 'completed',
      settledAt: now,
    });
    const completed = await ctx.port
      .retryStep(SCOPE, started.runId, 'root/agent:ask', { restart: true })
      .catch((error: unknown) => error);
    expect(completed).toMatchObject({
      code: 'workflow_step_not_retryable',
      action: expect.stringContaining('completed steps and finished runs cannot be restarted'),
    });
    expect((completed as Error).message).toContain('completed steps cannot be retried');

    await ctx.runtime.steps.update(started.runId, 'root/agent:ask', {
      status: 'cancelled',
    });
    const terminal = await ctx.port
      .retryStep(SCOPE, started.runId, 'root/agent:ask', { restart: true })
      .catch((error: unknown) => error);
    expect(terminal).toMatchObject({
      code: 'workflow_step_not_retryable',
      action: expect.stringContaining('completed steps and finished runs cannot be restarted'),
    });
    expect((terminal as Error).message).toContain('cannot restart in a finished run');
  });

  test('retryRun requires idempotencyKey with indeterminate steps and rejects completed runs', async () => {
    const started = await startRun(ctx);
    const now = '2026-01-01T00:00:00.000Z';
    await ctx.runtime.steps.insert({
      id: crypto.randomUUID(),
      runId: started.runId,
      pathKey: 'root/agent:ask',
      nodeId: 'ask',
      nodeType: 'agent',
      status: 'indeterminate',
      currentAttempt: 1,
      inputHash: 'hash',
      input: {},
      artifactRefs: [],
      error: null,
      startedAt: now,
      settledAt: null,
    });
    await ctx.runtime.runs.update(SCOPE.orgId, started.runId, {
      status: 'failed',
      outcome: 'failed',
      settledAt: now,
    });
    await expect(ctx.port.retryRun(SCOPE, started.runId, {})).rejects.toMatchObject({
      code: 'workflow_idempotency_required',
    });
    const retried = await ctx.port.retryRun(SCOPE, started.runId, {
      idempotencyKey: 'run-retry-1',
      reason: 'retry run',
    });
    expect(retried.run.status).toBe('queued');
    const step = await ctx.runtime.steps.find(started.runId, 'root/agent:ask');
    expect(step?.status).toBe('queued');

    await ctx.runtime.runs.update(SCOPE.orgId, started.runId, {
      status: 'completed',
      outcome: 'completed',
    });
    await expect(ctx.port.retryRun(SCOPE, started.runId, {})).rejects.toMatchObject({
      code: 'workflow_invalid_state',
    });
  });
});
