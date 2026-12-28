import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { DeskEvent } from '@harnesys/studio-shared';
import { eq } from 'drizzle-orm';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { DeskEventsPort } from '../../domain/desk/desk-events.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { sourceMaterializations, sources } from '../org-sqlite/org.schema.ts';
import { ensureOrgSchema } from '../org-sqlite/org-sql-ensure.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { invalidateOrgSqliteCache, openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { type AgentRow, agentsTable } from '../org-sqlite/schema/index.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';
import { SqlitePersistenceProvider } from '../persistence/sqlite/sqlite-persistence-provider.ts';
import { OrgTransactionStore } from '../persistence/transaction/org-transaction.store.ts';
import { AgentRegistryAdapter } from './agent-registry.adapter.ts';

export const AGENT_ORG_1 = 'org-1';
export const AGENT_ORG_2 = 'org-2';
export const AGENT_T0 = '2026-01-01T00:00:00.000Z';

export class RecordingDeskEvents extends DeskEventsPort {
  readonly emitted: Array<{ orgId: string; type: string }> = [];

  subscribe(): () => void {
    return () => undefined;
  }

  emit(orgId: string, event: DeskEvent): void {
    this.emitted.push({ orgId, type: event.type });
  }
}

export interface AgentHarness {
  adapter: AgentRegistryAdapter;
  provider: SqlitePersistenceProvider;
  transactions: OrgTransactionStore;
  layout: HostFsLayoutPort;
  deskEvents: RecordingDeskEvents;
  db(orgId?: string): OrgSqliteDb;
  rawAgent(id: string): AgentRow | undefined;
  seedSource(orgId: string, id: string, localPath: string): void;
  dispose(): void;
}

function createLayout(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      const dir = join(home, 'orgs', orgId);
      mkdirSync(dir, { recursive: true });
      const sqlite = new Database(join(dir, 'org.db'), { create: true });
      try {
        sqlite.exec('PRAGMA foreign_keys = ON');
        ensureOrgSchema(
          (sql) => sqlite.exec(sql),
          (sql) => sqlite.query(sql).all() as { name: string }[],
        );
      } finally {
        sqlite.close();
      }
    },
  } as HostFsLayoutPort;
}

export function agentRecord(
  overrides: Partial<AgentRecord> & Pick<AgentRecord, 'id'>,
): AgentRecord {
  return {
    orgId: AGENT_ORG_1,
    name: overrides.id,
    role: 'coder',
    instructions: 'do the work',
    budgetUsdDaily: null,
    level: 'top',
    parentId: null,
    departmentId: null,
    ownerActorId: null,
    executionProfileId: null,
    status: 'active',
    sharedSourceIds: [],
    sourceLevels: {},
    secretNames: [],
    skills: [],
    mcpServers: [],
    enabledPlugins: {},
    defaultModeId: null,
    defaultWorkspaceRef: null,
    config: {},
    hooks: [],
    createdAt: AGENT_T0,
    updatedAt: AGENT_T0,
    ...overrides,
  };
}

export function createAgentHarness(home: string): AgentHarness {
  const layout = createLayout(home);
  layout.ensureOrgDir(AGENT_ORG_1);
  layout.ensureOrgDir(AGENT_ORG_2);
  const provider = new SqlitePersistenceProvider(layout);
  const transactions = new OrgTransactionStore(provider, new RecordingLogger());
  const deskEvents = new RecordingDeskEvents();
  const adapter = new AgentRegistryAdapter(provider, transactions, deskEvents);
  const db = (orgId: string = AGENT_ORG_1): OrgSqliteDb => openOrgSqlite(layout, orgId).db;

  return {
    adapter,
    provider,
    transactions,
    layout,
    deskEvents,
    db,
    rawAgent: (id) => {
      const row = db().select().from(agentsTable).where(eq(agentsTable.id, id)).get();
      return row;
    },
    seedSource: (orgId, id, localPath) => {
      db(orgId)
        .insert(sources)
        .values({
          id,
          orgId,
          name: id,
          description: null,
          distributionJson: '{}',
          managed: false,
          availabilityJson: '[]',
          createdAt: AGENT_T0,
          updatedAt: AGENT_T0,
        })
        .run();
      db(orgId)
        .insert(sourceMaterializations)
        .values({
          orgId,
          sourceId: id,
          hostId: 'host-1',
          origin: 'git',
          localPath,
          state: 'ready',
          updatedAt: AGENT_T0,
        })
        .run();
    },
    dispose: () => {
      invalidateOrgSqliteCache(layout, AGENT_ORG_1);
      invalidateOrgSqliteCache(layout, AGENT_ORG_2);
    },
  };
}
