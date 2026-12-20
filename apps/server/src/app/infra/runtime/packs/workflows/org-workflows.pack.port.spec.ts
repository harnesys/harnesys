import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActorRef, WorkflowExportDocument, WorkflowSpec } from '@harnesys/contracts';
import { type CapabilityScope, WorkflowPackError } from 'harnesys';
import { ControlWorkflowRunUseCase } from '../../../../application/workflows/control/control-workflow-run.use-case.ts';
import { RetryWorkflowRunUseCase } from '../../../../application/workflows/control/retry-workflow-run.use-case.ts';
import { RetryWorkflowStepUseCase } from '../../../../application/workflows/control/retry-workflow-step.use-case.ts';
import { CreateWorkflowUseCase } from '../../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../../application/workflows/definitions/import-workflow.use-case.ts';
import { InMemoryWorkflowTemplateRepository } from '../../../../application/workflows/definitions/in-memory-workflow-template.repository.ts';
import { ListWorkflowsUseCase } from '../../../../application/workflows/definitions/list-workflows.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../../application/workflows/definitions/update-workflow.use-case.ts';
import {
  RecordingWorkflowDefinitionEvents,
  StubBundledTemplates,
  testTemplate,
} from '../../../../application/workflows/definitions/workflow-test.fixtures.ts';
import { GetWorkflowRunUseCase } from '../../../../application/workflows/runs/get-workflow-run.use-case.ts';
import { createRuntimeHarness } from '../../../../application/workflows/runs/workflow-runtime.fixture.ts';
import { InstantiateWorkflowTemplateUseCase } from '../../../../application/workflows/templates/instantiate-workflow-template.use-case.ts';
import { ListWorkflowTemplatesUseCase } from '../../../../application/workflows/templates/list-workflow-templates.use-case.ts';
import { GetWorkflowVersionUseCase } from '../../../../application/workflows/versions/get-workflow-version.use-case.ts';
import { PublishWorkflowUseCase } from '../../../../application/workflows/versions/publish-workflow.use-case.ts';
import type { ActorRecord } from '../../../../domain/actor/actor.ts';
import type { ActorDirectoryPort } from '../../../../domain/actor/actor-directory.port.ts';
import { createTestLayout } from '../../../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../../persistence/transaction/org-transaction.store.ts';
import { CoreWorkflowSpecValidator } from '../../../workflows/definitions/core-workflow-spec.validator.ts';
import { WorkflowDefinitionSqlAdapter } from '../../../workflows/definitions/workflow-definition.sql.adapter.ts';
import {
  agentSpec,
  minimalSpec,
  RecordingAudit,
  TestWorkflowActors,
} from '../../../workflows/definitions/workflow-sql.test-fixtures.ts';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { WorkflowDefinitionArchiveSqlAdapter } from './workflow-definition-archive.sql.adapter.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';

const USER_ID = 'user-1';
const AGENT_ID = '11111111-1111-4111-8111-111111111111';
const ORG_ID = '44444444-4444-4444-8444-444444444444';
const THREAD_ID = '55555555-5555-4555-8555-555555555555';
const SCOPE: CapabilityScope = {
  orgId: ORG_ID,
  agentId: AGENT_ID,
  sourceIds: [],
  threadId: THREAD_ID,
};

function actorRecord(
  kind: 'user' | 'agent',
  id: string,
  refId: string,
  displayName: string,
): ActorRecord {
  return {
    id,
    orgId: ORG_ID,
    kind,
    refId,
    displayName,
    handle: null,
    avatar: null,
    color: null,
    status: 'active',
    listed: true,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

function fakeActorDirectory(): ActorDirectoryPort {
  const owner = actorRecord('user', 'actor-user-1', USER_ID, 'Owner');
  const agent = actorRecord('agent', 'actor-agent-1', AGENT_ID, 'Worker');
  const directory = {
    findById: async (_orgId: string, id: string) =>
      id === owner.id ? owner : id === agent.id ? agent : null,
    findByRef: async (_orgId: string, kind: string, refId: string) =>
      kind === 'user' && refId === USER_ID
        ? owner
        : kind === 'agent' && refId === AGENT_ID
          ? agent
          : null,
    list: async () => [owner, agent],
    listAll: async () => [owner, agent],
    listUnitsByActorIds: async () => [],
    listAgentOwners: async (_orgId: string, agentIds: readonly string[]) =>
      agentIds.includes(AGENT_ID) ? [{ agentId: AGENT_ID, ownerActorId: owner.id, owner }] : [],
    create: async () => owner,
    update: async () => owner,
    markSeen: async () => undefined,
  };
  return directory as unknown as ActorDirectoryPort;
}

interface TestContext {
  home: string;
  provider: SqlitePersistenceProvider;
  repository: WorkflowDefinitionSqlAdapter;
  archive: WorkflowDefinitionArchiveSqlAdapter;
  audit: RecordingAudit;
  events: RecordingWorkflowDefinitionEvents;
  validator: CoreWorkflowSpecValidator;
  port: OrgWorkflowsPackPort;
  reader: WorkflowDefinitionReaderAdapter;
  runtime: ReturnType<typeof createRuntimeHarness>;
  orgTemplates: InMemoryWorkflowTemplateRepository;
  close(): void;
}

function setup(): TestContext {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-pack-'));
  const provider = new SqlitePersistenceProvider(createTestLayout(home));
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const actors = new TestWorkflowActors();
  const repository = new WorkflowDefinitionSqlAdapter(provider, transactions, actors);
  const archive = new WorkflowDefinitionArchiveSqlAdapter(provider, transactions);
  const validator = new CoreWorkflowSpecValidator();
  const audit = new RecordingAudit();
  const events = new RecordingWorkflowDefinitionEvents();
  const orgTemplates = new InMemoryWorkflowTemplateRepository();
  const bundled = new StubBundledTemplates([
    testTemplate('bundled:audit', 'bundled', 'Bundled Audit', ['audit']),
  ]);
  const runtime = createRuntimeHarness();

  const definitions = {
    list: new ListWorkflowsUseCase(repository),
    get: new GetWorkflowUseCase(repository),
    getVersion: new GetWorkflowVersionUseCase(repository),
    create: new CreateWorkflowUseCase(repository, validator, actors, audit, events),
    update: new UpdateWorkflowUseCase(repository, validator, audit, events),
    publish: new PublishWorkflowUseCase(repository, validator, actors, audit, events),
    export: new ExportWorkflowUseCase(repository),
    import: new ImportWorkflowUseCase(repository, validator, actors, audit, events),
  };
  const templates = {
    list: new ListWorkflowTemplatesUseCase(orgTemplates, bundled),
    instantiate: new InstantiateWorkflowTemplateUseCase(
      repository,
      orgTemplates,
      bundled,
      validator,
      actors,
      audit,
      events,
    ),
  };
  const port = new OrgWorkflowsPackPort({
    definitions,
    templates,
    archive,
    runs: {
      launch: runtime.launcher,
      get: runtime.getRun,
      control: runtime.controlRun,
      retryRun: runtime.retryRun,
      retryStep: runtime.retryStep,
      events: runtime.eventRepo,
      repo: runtime.runs,
    },
    actors: fakeActorDirectory(),
    audit,
    events,
  });
  const reader = new WorkflowDefinitionReaderAdapter(repository);
  return {
    home,
    provider,
    repository,
    archive,
    audit,
    events,
    validator,
    port,
    reader,
    runtime,
    orgTemplates,
    close() {
      rmSync(home, { recursive: true, force: true });
    },
  };
}

let ctx: TestContext;

beforeEach(() => {
  ctx = setup();
});

afterEach(() => {
  ctx.close();
});

async function createPublished(
  name = 'Audit',
  slug = 'audit',
  spec: WorkflowSpec = agentSpec(),
): Promise<{ workflowId: string; versionId: string; spec: WorkflowSpec }> {
  const created = await ctx.port.createWorkflow(SCOPE, { name, slug, spec });
  const published = await ctx.port.publishWorkflow(SCOPE, created.definition.id, {
    changeNote: 'first',
  });
  return {
    workflowId: created.definition.id,
    versionId: published.version.id,
    spec,
  };
}

function registerRuntimeWorkflow(input: {
  workflowId: string;
  versionId: string;
  spec: WorkflowSpec;
  name?: string;
}): void {
  ctx.runtime.registerWorkflow(input.workflowId, input.spec, {
    versionId: input.versionId,
    versionNumber: 1,
    ...(input.name === undefined ? {} : { name: input.name }),
  });
}

async function startRun(input?: {
  workflowId?: string;
  versionId?: string;
  spec?: WorkflowSpec;
}): Promise<{ runId: string; workflowId: string; versionId: string; spec: WorkflowSpec }> {
  const created =
    input?.workflowId === undefined
      ? await createPublished('Audit', 'audit', input?.spec ?? agentSpec())
      : {
          workflowId: input.workflowId,
          versionId: input.versionId ?? (await createPublished()).versionId,
          spec: input.spec ?? agentSpec(),
        };
  registerRuntimeWorkflow({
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
  return {
    runId: started.run.id,
    workflowId: created.workflowId,
    versionId: created.versionId,
    spec: created.spec,
  };
}

describe('OrgWorkflowsPackPort definitions and templates', () => {
  test('list/get/create/update/publish/getVersion/export flow works through use-cases', async () => {
    const created = await ctx.port.createWorkflow(SCOPE, {
      name: 'Audit Files',
      slug: 'audit-files',
      tags: ['audit'],
      spec: agentSpec(),
    });
    expect(created.definition.slug).toBe('audit-files');
    expect(created.definition.status).toBe('draft');
    expect(created.definition.createdBy?.id).toBe('actor-user-1');

    const listed = await ctx.port.listWorkflows(SCOPE, { query: 'audit' });
    expect(listed.items.map((item) => item.id)).toEqual([created.definition.id]);

    const fetched = await ctx.port.getWorkflow(SCOPE, created.definition.id);
    expect(fetched.definition.id).toBe(created.definition.id);

    const updated = await ctx.port.updateWorkflow(SCOPE, created.definition.id, {
      spec: minimalSpec('Audit v2'),
      tags: ['updated'],
    });
    expect(updated.definition.tags).toEqual(['updated']);
    expect(updated.definition.draft?.spec.meta.name).toBe('Audit v2');

    const published = await ctx.port.publishWorkflow(SCOPE, created.definition.id, {
      changeNote: 'release',
    });
    expect(published.definition.status).toBe('active');
    expect(published.version.status).toBe('published');

    const version = await ctx.port.getWorkflowVersion(
      SCOPE,
      created.definition.id,
      published.version.id,
    );
    expect(version.version.id).toBe(published.version.id);

    const exported = await ctx.port.exportWorkflow(SCOPE, created.definition.id);
    expect(exported.format).toBe('harnesys.workflow');
    expect(exported.versions).toHaveLength(1);

    await ctx.port.updateWorkflow(SCOPE, created.definition.id, { spec: minimalSpec('Audit v3') });
    const allVersions = await ctx.port.exportWorkflow(SCOPE, created.definition.id);
    expect(allVersions.versions.map((entry) => entry.status)).toEqual(['published', 'draft']);
    const pinned = await ctx.port.exportWorkflow(
      SCOPE,
      created.definition.id,
      published.version.id,
    );
    expect(pinned.versions.map((entry) => entry.id)).toEqual([published.version.id]);
  });

  test('archive hides from default list, blocks update/publish/run and restores by version state', async () => {
    const published = await createPublished();
    const archived = await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, true);
    expect(archived.definition.status).toBe('archived');
    expect(ctx.events.events.at(-1)).toMatchObject({
      type: 'definition',
      action: 'archived',
      orgId: ORG_ID,
      workflowId: published.workflowId,
    });
    expect((await ctx.port.listWorkflows(SCOPE, {})).items).toHaveLength(0);
    expect((await ctx.port.listWorkflows(SCOPE, { status: 'archived' })).items).toHaveLength(1);
    await expect(
      ctx.port.updateWorkflow(SCOPE, archived.definition.id, { name: 'Nope' }),
    ).rejects.toMatchObject({
      code: 'workflow_archived',
    });
    await expect(ctx.port.publishWorkflow(SCOPE, archived.definition.id, {})).rejects.toMatchObject(
      {
        code: 'workflow_archived',
      },
    );
    await expect(
      ctx.port.startRun(SCOPE, { workflowId: archived.definition.id, inputs: {} }),
    ).rejects.toMatchObject({ code: 'workflow_archived' });

    const restored = await ctx.port.setWorkflowArchived(SCOPE, archived.definition.id, false);
    expect(restored.definition.status).toBe('active');
    expect(ctx.events.events.at(-1)).toMatchObject({
      action: 'restored',
      workflowId: archived.definition.id,
    });

    const draftOnly = await ctx.port.createWorkflow(SCOPE, {
      name: 'Draft only',
      slug: 'draft-only',
      spec: minimalSpec('Draft only'),
    });
    const archivedDraft = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, true);
    expect(archivedDraft.definition.status).toBe('archived');
    const restoredDraft = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, false);
    expect(restoredDraft.definition.status).toBe('draft');

    const eventsBeforeIdempotent = ctx.events.events.length;
    const idempotent = await ctx.port.setWorkflowArchived(SCOPE, draftOnly.definition.id, false);
    expect(idempotent.definition.status).toBe('draft');
    expect(ctx.audit.rows.filter((row) => row.action === 'workflow_archived').length).toBe(2);
    expect(ctx.events.events).toHaveLength(eventsBeforeIdempotent);
  });

  test('templates list and instantiate work, with template errors mapped', async () => {
    const listed = await ctx.port.listTemplates(SCOPE, { query: 'audit' });
    expect(listed.items.map((item) => item.id)).toContain('bundled:audit');

    const instantiated = await ctx.port.instantiateTemplate(SCOPE, 'bundled:audit', {
      name: 'From template',
    });
    expect(instantiated.definition.status).toBe('draft');
    expect(instantiated.definition.name).toBe('From template');
    expect(instantiated.definition.draft?.spec.meta.name).toBe('Bundled Audit');

    const orgTemplate = await ctx.orgTemplates.createTemplate(ORG_ID, {
      id: crypto.randomUUID(),
      name: 'Org template',
      description: 'org',
      tags: ['org'],
      spec: minimalSpec('Org'),
      createdBy: null,
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
    });
    const fromOrg = await ctx.port.instantiateTemplate(SCOPE, orgTemplate.id, {
      slug: 'org-flow',
    });
    expect(fromOrg.definition.slug).toBe('org-flow');

    await expect(ctx.port.instantiateTemplate(SCOPE, 'bundled:missing', {})).rejects.toMatchObject({
      code: 'workflow_template_not_found',
    });
    await expect(
      ctx.port.instantiateTemplate(SCOPE, 'bundled:audit', { slug: 'org-flow' }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });
  });

  test('import maps agents and reports validation/import errors', async () => {
    const source = await createPublished('Imported source', 'import-source', agentSpec());
    const document = await ctx.port.exportWorkflow(SCOPE, source.workflowId);
    const mappedAgent = '22222222-2222-4222-8222-222222222222';
    const imported = await ctx.port.importWorkflow(SCOPE, {
      document,
      slug: 'imported-copy',
      agentMapping: { [AGENT_ID]: mappedAgent },
    });
    expect(imported.definition.slug).toBe('imported-copy');
    expect(imported.definition.activeVersion?.capabilities.agents).toEqual([
      { agentId: mappedAgent, nodeIds: ['ask'] },
    ]);

    await expect(
      ctx.port.importWorkflow(SCOPE, { document, slug: 'imported-copy' }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });

    const brokenDocument = {
      ...document,
      versions: [],
    } as unknown as WorkflowExportDocument;
    const invalid = await ctx.port
      .importWorkflow(SCOPE, { document: brokenDocument })
      .catch((error: unknown) => error);
    expect(invalid).toBeInstanceOf(WorkflowPackError);
    expect((invalid as WorkflowPackError).code).toBe('workflow_import_invalid');
    const issues = (
      (invalid as WorkflowPackError).details as { issues?: Array<{ action?: string }> }
    ).issues;
    expect(issues?.length).toBeGreaterThan(0);
    expect(issues?.every((issue) => typeof issue.action === 'string')).toBe(true);
  });

  test('definition errors are mapped to actionable pack errors', async () => {
    const missingId = crypto.randomUUID();
    await expect(ctx.port.getWorkflow(SCOPE, missingId)).rejects.toMatchObject({
      code: 'workflow_not_found',
    });
    const created = await ctx.port.createWorkflow(SCOPE, {
      name: 'Audit',
      slug: 'audit',
      spec: minimalSpec(),
    });
    await expect(
      ctx.port.getWorkflowVersion(SCOPE, created.definition.id, crypto.randomUUID()),
    ).rejects.toMatchObject({ code: 'workflow_version_not_found' });
    await expect(
      ctx.port.createWorkflow(SCOPE, { name: 'Other', slug: 'audit', spec: minimalSpec() }),
    ).rejects.toMatchObject({ code: 'workflow_slug_taken' });
    await expect(
      ctx.port.publishWorkflow(SCOPE, created.definition.id, {
        spec: { meta: { name: 'bad' }, graph: { nodes: [], edges: [] } } as unknown as WorkflowSpec,
      }),
    ).rejects.toMatchObject({ code: 'workflow_validation_failed' });
  });
});

describe('OrgWorkflowsPackPort runs and control', () => {
  test('startRun uses published version, thread origin and agent actor initiator', async () => {
    const created = await createPublished('Audit', 'audit', agentSpec());
    registerRuntimeWorkflow({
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
    await expect(
      ctx.port.startRun(SCOPE, { workflowId: draftOnly.definition.id, inputs: {} }),
    ).rejects.toMatchObject({ code: 'version_not_published' });
  });

  test('startRun requires confirm:true when preflight requires confirmation and forwards confirm', async () => {
    const created = await createPublished('Audit', 'audit', agentSpec());
    registerRuntimeWorkflow({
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
    const created = await createPublished('Audit', 'audit', agentSpec());
    registerRuntimeWorkflow({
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
    const started = await startRun();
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
    const started = await startRun();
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
    const started = await startRun();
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

  test('retryRun requires idempotencyKey with indeterminate steps and rejects completed runs', async () => {
    const started = await startRun();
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

describe('WorkflowDefinitionReaderAdapter', () => {
  test('resolves published versions, drafts, archives and definitions', async () => {
    const published = await createPublished('Audit', 'audit', agentSpec());
    const active = await ctx.reader.resolvePublishedVersion(ORG_ID, published.workflowId);
    expect(active?.versionId).toBe(published.versionId);
    expect(active?.spec).toEqual(published.spec);
    expect(
      await ctx.reader.resolveVersion(ORG_ID, published.workflowId, published.versionId),
    ).toBeDefined();

    const draftOnly = await ctx.port.createWorkflow(SCOPE, {
      name: 'Draft only',
      slug: 'draft-only',
      spec: minimalSpec('Draft'),
    });
    expect(
      await ctx.reader.resolvePublishedVersion(ORG_ID, draftOnly.definition.id),
    ).toBeUndefined();
    const draftVersionId = draftOnly.definition.draftVersionId;
    expect(draftVersionId).toBeDefined();
    if (draftVersionId !== undefined && draftVersionId !== null) {
      expect(
        await ctx.reader.resolveVersion(ORG_ID, draftOnly.definition.id, draftVersionId),
      ).toBeDefined();
      expect(
        await ctx.reader.resolvePublishedVersion(ORG_ID, draftOnly.definition.id, draftVersionId),
      ).toBeUndefined();
    }

    const found = await ctx.reader.findDefinition(ORG_ID, published.workflowId);
    expect(found).toMatchObject({
      id: published.workflowId,
      name: 'Audit',
      activeVersionId: published.versionId,
      status: 'active',
    });

    await ctx.port.setWorkflowArchived(SCOPE, published.workflowId, true);
    expect(await ctx.reader.resolvePublishedVersion(ORG_ID, published.workflowId)).toBeUndefined();
    expect(
      await ctx.reader.resolveVersion(ORG_ID, published.workflowId, published.versionId),
    ).toBeDefined();
    expect((await ctx.reader.findDefinition(ORG_ID, published.workflowId))?.status).toBe(
      'archived',
    );
  });
});
