import type { OrgExecutionSnapshot } from '@harnesys/contracts';
import {
  type PersistenceHarness,
  postgresHarness,
  RUN_POSTGRES,
  sqliteHarness,
  tempHome,
} from '../persistence/org-persistence.fixture.ts';
import { RecordingLogger } from '../persistence/sqlite/persistence-session.fixture.ts';

export { RUN_POSTGRES };

const NOW = '2026-12-02T00:00:00.000Z';

export interface FleetHarness extends PersistenceHarness {
  logger: RecordingLogger;
  createOrg(label: string): Promise<string>;
  cleanup(orgIds: readonly string[]): Promise<void>;
}

export function fleetSqliteHarness(home: string): FleetHarness {
  return decorate(sqliteHarness(home));
}

export function fleetPostgresHarness(): FleetHarness {
  return decorate(postgresHarness());
}

function decorate(base: PersistenceHarness): FleetHarness {
  return {
    ...base,
    logger: new RecordingLogger(),
    async createOrg(label: string): Promise<string> {
      const orgId = base.orgId(label);
      const session = await base.provider.openOrg(orgId);
      await session.kysely
        .insertInto('orgs')
        .values({ id: orgId, name: `Org ${orgId}`, created_at: NOW, updated_at: NOW })
        .execute();
      return orgId;
    },
    async cleanup(orgIds: readonly string[]): Promise<void> {
      if (orgIds.length > 0) {
        const session = await base.provider.openOrg(orgIds[0] ?? 'cleanup');
        await session.kysely
          .deleteFrom('threads')
          .where('org_id', 'in', [...orgIds])
          .execute();
        await session.kysely
          .deleteFrom('orgs')
          .where('id', 'in', [...orgIds])
          .execute();
      }
      await base.close();
    },
  };
}

export function tempFleetHome(label: string): string {
  return tempHome(`fleet-${label}`);
}

export function snapshotAt(revision: number): OrgExecutionSnapshot {
  return {
    schemaVersion: 2,
    revision,
    agents: [],
    sources: [],
    repositoryWorktrees: [],
    hosts: [],
    connections: [],
    providers: [],
    models: [],
    fileAccessRules: [],
    runtime: {
      skillsSourceAutoLoad: true,
      skillsEnabled: true,
      skillsPolicy: 'open',
      maxConcurrentRuns: null,
      orgDailyBudgetUsd: null,
      workflowAgentConcurrency: 16,
      workflowsEnabled: true,
      timezone: 'UTC',
      browser: { defaultEngine: 'auto' },
      webSearch: {
        provider: 'duckduckgo',
        searxngUrl: '',
        maxResults: 5,
      },
      autoMode: { enabled: false, modelId: '', prompt: '' },
    },
  };
}

export function placementRow(input: {
  orgId: string;
  runId: string;
  threadId?: string;
  profileId?: string;
  createdAt?: string;
}) {
  return {
    runId: input.runId,
    orgId: input.orgId,
    threadId: input.threadId ?? 'thread-1',
    profileId: input.profileId ?? 'profile-1',
    configRevision: 1,
    createdAt: input.createdAt ?? NOW,
    lastReason: 'waiting',
    attempt: 0,
    priority: 3,
    trigger: { kind: 'issue' as const, id: input.runId },
    expiresAt: null,
    payload: { agentId: 'agent-1', text: 'hello' },
    lastCandidatesJson: '[]',
  };
}
