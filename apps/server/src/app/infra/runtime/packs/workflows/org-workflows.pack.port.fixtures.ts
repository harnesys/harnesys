import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { WorkflowSpec } from '@harnesys/contracts';
import type { CapabilityScope } from 'harnesys';
import { CreateWorkflowUseCase } from '../../../../application/workflows/definitions/create-workflow.use-case.ts';
import { ExportWorkflowUseCase } from '../../../../application/workflows/definitions/export-workflow.use-case.ts';
import { GetWorkflowUseCase } from '../../../../application/workflows/definitions/get-workflow.use-case.ts';
import { ImportWorkflowUseCase } from '../../../../application/workflows/definitions/import-workflow.use-case.ts';
import { InMemoryWorkflowTemplateRepository } from '../../../../application/workflows/definitions/in-memory-workflow-template.repository.ts';
import { ListWorkflowsUseCase } from '../../../../application/workflows/definitions/list-workflows.use-case.ts';
import { SetWorkflowArchiveUseCase } from '../../../../application/workflows/definitions/set-workflow-archive.use-case.ts';
import { UpdateWorkflowUseCase } from '../../../../application/workflows/definitions/update-workflow.use-case.ts';
import {
  RecordingWorkflowDefinitionEvents,
  StubBundledTemplates,
  testTemplate,
} from '../../../../application/workflows/definitions/workflow-test.fixtures.ts';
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
  RecordingAudit,
  TestWorkflowActors,
} from '../../../workflows/definitions/workflow-sql.test-fixtures.ts';
import { OrgWorkflowsPackPort } from './org-workflows.pack.port.ts';
import { WorkflowDefinitionArchiveSqlAdapter } from './workflow-definition-archive.sql.adapter.ts';
import { WorkflowDefinitionReaderAdapter } from './workflow-definition-reader.adapter.ts';

export const USER_ID = 'user-1';
export const AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const ORG_ID = '44444444-4444-4444-8444-444444444444';
export const THREAD_ID = '55555555-5555-4555-8555-555555555555';
export const SCOPE: CapabilityScope = {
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
  return {
    findById: async (_orgId, id) => {
      if (id === owner.id) {
        return owner;
      }
      if (id === agent.id) {
        return agent;
      }
      return null;
    },
    findByRef: async (_orgId, kind, refId) => {
      if (kind === 'user' && refId === USER_ID) {
        return owner;
      }
      if (kind === 'agent' && refId === AGENT_ID) {
        return agent;
      }
      return null;
    },
    list: async () => [owner, agent],
    listAll: async () => [owner, agent],
    listUnitsByActorIds: async () => [],
    listAgentOwners: async (_orgId, agentIds) =>
      agentIds.includes(AGENT_ID) ? [{ agentId: AGENT_ID, ownerActorId: owner.id, owner }] : [],
    create: async () => owner,
    update: async () => owner,
    markSeen: async () => undefined,
  };
}

export interface TestContext {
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

export function setup(): TestContext {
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
    setArchive: new SetWorkflowArchiveUseCase(repository, audit, events, runtime.archiveCascade),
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

export async function createPublished(
  ctx: TestContext,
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

export function registerRuntimeWorkflow(
  ctx: TestContext,
  input: {
    workflowId: string;
    versionId: string;
    spec: WorkflowSpec;
    name?: string;
  },
): void {
  ctx.runtime.registerWorkflow(input.workflowId, input.spec, {
    versionId: input.versionId,
    versionNumber: 1,
    ...(input.name === undefined ? {} : { name: input.name }),
  });
}

export async function startRun(
  ctx: TestContext,
  input?: {
    workflowId?: string;
    versionId?: string;
    spec?: WorkflowSpec;
  },
): Promise<{ runId: string; workflowId: string; versionId: string; spec: WorkflowSpec }> {
  const created =
    input?.workflowId === undefined
      ? await createPublished(ctx, 'Audit', 'audit', input?.spec ?? agentSpec())
      : {
          workflowId: input.workflowId,
          versionId: input.versionId ?? (await createPublished(ctx)).versionId,
          spec: input.spec ?? agentSpec(),
        };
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
  return {
    runId: started.run.id,
    workflowId: created.workflowId,
    versionId: created.versionId,
    spec: created.spec,
  };
}
