import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActorRef, MachineOrgEntry, WorkflowSpec } from '@harnesys/contracts';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { WorkflowActorRefPort } from '../../../../domain/workflow/definition/workflow-actor.port.ts';
import { buildWorkflowVersionContent } from '../../../../domain/workflow/definition/workflow-definition.ts';
import type {
  WorkflowAttemptRecord,
  WorkflowRunRecord,
  WorkflowStepRecord,
} from '../../../../domain/workflow/run/workflow-run.ts';
import { emptyRunUsage } from '../../../../domain/workflow/run/workflow-run.ts';
import { createTestLayout } from '../../../issues/board-repository.test-layout.ts';
import type { PersistenceProvider } from '../../../persistence/persistence-provider.ts';
import { RecordingLogger } from '../../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../../persistence/transaction/org-transaction.store.ts';
import { CoreWorkflowSpecValidator } from '../../definitions/core-workflow-spec.validator.ts';
import { WorkflowDefinitionSqlAdapter } from '../../definitions/workflow-definition.sql.adapter.ts';
import { WorkflowDefinitionReaderAdapter } from '../workflow-definition-reader.adapter.ts';
import { WorkflowAmendmentSqlRepository } from './workflow-amendment.sql.repository.ts';
import { WorkflowArtifactSqlRepository } from './workflow-artifact.sql.repository.ts';
import { WorkflowEventSqlRepository } from './workflow-event.sql.repository.ts';
import { WorkflowHumanTaskSqlRepository } from './workflow-human.sql.repository.ts';
import { WorkflowRunSqlRepository } from './workflow-run.sql.repository.ts';
import { WorkflowStepSqlRepository } from './workflow-step.sql.repository.ts';

export class TestRuntimeActors extends WorkflowActorRefPort {
  readonly byId = new Map<string, ActorRef>();

  constructor() {
    super();
    this.byId.set('actor-user-1', {
      id: 'actor-user-1',
      kind: 'user',
      displayName: 'Test User',
      handle: 'test',
      avatar: null,
      color: null,
      status: 'active',
    });
  }

  override async resolveUserActorRef(_orgId: string, userId: string): Promise<ActorRef | null> {
    return this.byId.get(`actor-${userId}`) ?? null;
  }

  override async resolveActorRefById(_orgId: string, actorId: string): Promise<ActorRef | null> {
    return this.byId.get(actorId) ?? null;
  }
}

export class TestOrgMachineStore extends OrgMachineStore {
  readonly entries: MachineOrgEntry[] = [];

  constructor(orgIds: string[]) {
    super();
    for (const orgId of orgIds) {
      this.entries.push({ orgId, name: 'Org', description: '', role: 'worker' });
    }
  }

  override list(): MachineOrgEntry[] {
    return this.entries;
  }
  override upsert(entry: MachineOrgEntry): void {
    this.entries.push(entry);
  }
  override remove(orgId: string): void {
    const index = this.entries.findIndex((entry) => entry.orgId === orgId);
    if (index >= 0) {
      this.entries.splice(index, 1);
    }
  }
  override getActive(): string | null {
    return this.entries[0]?.orgId ?? null;
  }
  override setActive(_orgId: string | null): void {}
  override get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((entry) => entry.orgId === orgId);
  }
}

export interface WorkflowRuntimeSqlRepos {
  readonly runs: WorkflowRunSqlRepository;
  readonly steps: WorkflowStepSqlRepository;
  readonly amendments: WorkflowAmendmentSqlRepository;
  readonly humanTasks: WorkflowHumanTaskSqlRepository;
  readonly artifacts: WorkflowArtifactSqlRepository;
  readonly events: WorkflowEventSqlRepository;
  readonly definitions: WorkflowDefinitionSqlAdapter;
  readonly reader: WorkflowDefinitionReaderAdapter;
}

export function createWorkflowRuntimeSqlRepos(input: {
  provider: PersistenceProvider;
  transactions: OrgTransactionStore;
  orgs: OrgMachineStore;
  actors: TestRuntimeActors;
}): WorkflowRuntimeSqlRepos {
  return {
    runs: new WorkflowRunSqlRepository(input.provider, input.transactions),
    steps: new WorkflowStepSqlRepository(input.provider, input.transactions, input.orgs),
    amendments: new WorkflowAmendmentSqlRepository(
      input.provider,
      input.transactions,
      input.actors,
      input.orgs,
    ),
    humanTasks: new WorkflowHumanTaskSqlRepository(
      input.provider,
      input.transactions,
      input.actors,
      input.orgs,
    ),
    artifacts: new WorkflowArtifactSqlRepository(input.provider, input.transactions, input.orgs),
    events: new WorkflowEventSqlRepository(input.provider, input.transactions, input.orgs),
    definitions: new WorkflowDefinitionSqlAdapter(input.provider, input.transactions, input.actors),
    reader: new WorkflowDefinitionReaderAdapter(
      new WorkflowDefinitionSqlAdapter(input.provider, input.transactions, input.actors),
    ),
  };
}

export interface SqliteWorkflowRuntimeStore extends WorkflowRuntimeSqlRepos {
  readonly orgId: string;
  readonly home: string;
  readonly provider: SqlitePersistenceProvider;
  readonly transactions: OrgTransactionStore;
  readonly orgs: TestOrgMachineStore;
  readonly actors: TestRuntimeActors;
  readonly validator: CoreWorkflowSpecValidator;
  close(): void;
}

export function createSqliteWorkflowRuntimeStore(): SqliteWorkflowRuntimeStore {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-runtime-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const orgId = crypto.randomUUID();
  const orgs = new TestOrgMachineStore([orgId]);
  const actors = new TestRuntimeActors();
  const repos = createWorkflowRuntimeSqlRepos({ provider, transactions, orgs, actors });
  return {
    ...repos,
    orgId,
    home,
    provider,
    transactions,
    orgs,
    actors,
    validator: new CoreWorkflowSpecValidator(),
    close(): void {
      rmSync(home, { recursive: true, force: true });
    },
  };
}

export function runtimeTestSpec(name = 'Runtime Test'): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    schemaVersion: 1,
    meta: { name, tags: [] },
    inputs: { type: 'object', properties: { value: { type: 'string' } } },
    outputs: { type: 'object' },
    phases: [],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'end', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'end' }],
    },
  });
}

export async function seedPublishedWorkflow(
  repos: WorkflowRuntimeSqlRepos,
  orgId: string,
  name = 'Runtime Test',
): Promise<{ workflowId: string; versionId: string }> {
  const workflowId = crypto.randomUUID();
  const versionId = crypto.randomUUID();
  const now = new Date().toISOString();
  const spec = runtimeTestSpec(name);
  const content = buildWorkflowVersionContent(spec);
  await repos.definitions.createDefinition(orgId, {
    id: workflowId,
    slug: `runtime-${workflowId.slice(0, 8)}`,
    name,
    description: '',
    tags: [],
    status: 'active',
    activeVersionId: versionId,
    createdBy: null,
    createdAt: now,
    updatedAt: now,
    version: {
      id: versionId,
      versionNumber: 1,
      status: 'published',
      ...content,
      publishedAt: now,
      publishedBy: null,
      createdAt: now,
    },
  });
  return { workflowId, versionId };
}

const FACTORY_NOW = '2026-01-02T03:04:05.000Z';

export function makeRunRecord(
  orgId: string,
  workflowId: string,
  versionId: string,
  overrides: Partial<WorkflowRunRecord> = {},
): WorkflowRunRecord {
  return {
    id: crypto.randomUUID(),
    orgId,
    definitionId: workflowId,
    versionId,
    currentAmendmentId: null,
    origin: 'api',
    initiator: null,
    status: 'queued',
    outcome: null,
    inputs: { value: 'input' },
    outputs: null,
    verdict: null,
    usage: emptyRunUsage(),
    parentRunId: null,
    parentStepPath: null,
    idempotencyKey: null,
    leaseOwner: null,
    leaseExpiresAt: null,
    leaseEpoch: 0,
    stopReason: null,
    errorCode: null,
    error: null,
    waitingReason: null,
    createdAt: FACTORY_NOW,
    startedAt: null,
    settledAt: null,
    ...overrides,
    archivedAt: overrides.archivedAt ?? null,
  };
}

export function makeStepRecord(
  runId: string,
  overrides: Partial<WorkflowStepRecord> = {},
): WorkflowStepRecord {
  return {
    id: crypto.randomUUID(),
    runId,
    pathKey: 'root/agent:work',
    nodeId: 'work',
    nodeType: 'agent',
    status: 'queued',
    currentAttempt: 0,
    inputHash: 'hash-1',
    input: { prompt: 'hi' },
    artifactRefs: [],
    error: null,
    startedAt: null,
    settledAt: null,
    pendingIdempotencyKey: null,
    ...overrides,
  };
}

export function makeAttemptRecord(
  stepId: string,
  overrides: Partial<WorkflowAttemptRecord> = {},
): WorkflowAttemptRecord {
  return {
    id: crypto.randomUUID(),
    stepId,
    attempt: 1,
    status: 'running',
    error: null,
    stallReason: null,
    childRunId: null,
    childThreadId: null,
    childWorkflowRunId: null,
    scriptRunId: null,
    humanTaskId: null,
    idempotencyKey: 'attempt-key',
    costUsd: 0,
    tokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    startedAt: FACTORY_NOW,
    settledAt: null,
    durationMs: null,
    ...overrides,
  };
}
