import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ActorRef, WorkflowSpec } from '@harnesys/contracts';
import { WorkflowSpecSchema } from '@harnesys/contracts';
import {
  OrgAudit,
  type OrgAuditListQuery,
  type OrgAuditPage,
  type OrgAuditRow,
} from '../../../domain/fleet/org-audit.port.ts';
import type { UserPrincipal } from '../../../domain/identity/principal.ts';
import { WorkflowActorRefPort } from '../../../domain/workflow/definition/workflow-actor.port.ts';
import { createTestLayout } from '../../issues/board-repository.test-layout.ts';
import { RecordingLogger } from '../../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../../persistence/transaction/org-transaction.store.ts';
import { CoreWorkflowSpecValidator } from './core-workflow-spec.validator.ts';
import { WorkflowDefinitionSqlAdapter } from './workflow-definition.sql.adapter.ts';
import { WorkflowTemplateSqlAdapter } from './workflow-template.sql.adapter.ts';

export const TEST_AGENT_ID = '11111111-1111-4111-8111-111111111111';
export const TEST_AGENT_ID_2 = '22222222-2222-4222-8222-222222222222';
export const TEST_SUBFLOW_ID = '55555555-5555-4555-8555-555555555555';

export function minimalSpec(name = 'Audit'): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name },
    phases: [{ id: 'scan', title: 'Scan' }],
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'done', type: 'end' },
      ],
      edges: [{ id: 'e1', from: 'start', fromHandle: 'out', to: 'done' }],
    },
  });
}

export function agentSpec(agentId = TEST_AGENT_ID): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Audit' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'ask', type: 'agent', agentId, prompt: 'Check the file' },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'ask' },
        { id: 'e2', from: 'ask', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

export function subflowSpec(workflowId = TEST_SUBFLOW_ID): WorkflowSpec {
  return WorkflowSpecSchema.parse({
    meta: { name: 'Parent' },
    graph: {
      nodes: [
        { id: 'start', type: 'start' },
        { id: 'call', type: 'subflow', workflowId, inputs: {} },
        { id: 'done', type: 'end' },
      ],
      edges: [
        { id: 'e1', from: 'start', fromHandle: 'out', to: 'call' },
        { id: 'e2', from: 'call', fromHandle: 'out', to: 'done' },
      ],
    },
  });
}

export function testPrincipal(orgId: string): UserPrincipal {
  return {
    kind: 'user',
    userId: 'user-1',
    orgId,
    capabilities: ['desk.read', 'desk.write'],
    isHostAdmin: false,
  };
}

export class TestWorkflowActors extends WorkflowActorRefPort {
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

export class RecordingAudit extends OrgAudit {
  readonly rows: OrgAuditRow[] = [];

  override async append(orgId: string, row: OrgAuditRow): Promise<void> {
    void orgId;
    this.rows.push(row);
  }

  override async list(_orgId: string, _query: OrgAuditListQuery): Promise<OrgAuditPage> {
    return { items: [], total: 0 };
  }
}

export interface SqliteWorkflowStore {
  readonly orgId: string;
  readonly home: string;
  readonly provider: SqlitePersistenceProvider;
  readonly definitions: WorkflowDefinitionSqlAdapter;
  readonly templates: WorkflowTemplateSqlAdapter;
  readonly validator: CoreWorkflowSpecValidator;
  readonly actors: TestWorkflowActors;
  readonly audit: RecordingAudit;
  close(): void;
}

export function createSqliteWorkflowStore(): SqliteWorkflowStore {
  const home = mkdtempSync(join(tmpdir(), 'harnesys-workflow-defs-'));
  const layout = createTestLayout(home);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const actors = new TestWorkflowActors();
  const definitions = new WorkflowDefinitionSqlAdapter(provider, transactions, actors);
  const templates = new WorkflowTemplateSqlAdapter(provider, transactions, actors);
  return {
    orgId: crypto.randomUUID(),
    home,
    provider,
    definitions,
    templates,
    validator: new CoreWorkflowSpecValidator(),
    actors,
    audit: new RecordingAudit(),
    close(): void {
      rmSync(home, { recursive: true, force: true });
    },
  };
}
