import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { ThreadInsert } from '../../domain/thread/thread.ts';
import type { OrgSqliteDb } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable } from '../org-sqlite/schema/index.ts';
import { ORG_1 } from './thread-repository.fixture.constants.ts';

const T0 = '2026-01-01T00:00:00.000Z';

export interface RunSeed {
  runId: string;
  orgId?: string;
  threadId: string;
  status: string;
  createdAt: string;
  parentRunId?: string;
  leaseExpiresAt?: number;
  startedByUserId?: string;
  via?: string;
  onNodeId?: string;
}

export function createLayout(home: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(home, 'orgs', orgId, 'org.db'),
    identityDbPath: () => join(home, 'identity.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(home, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

export function baseThreadOf(id: string, overrides: Partial<ThreadInsert> = {}): ThreadInsert {
  return {
    id,
    orgId: ORG_1,
    title: id,
    kind: 'chat',
    parentThreadId: null,
    forkAt: null,
    inheritedEventCount: 0,
    metadata: {},
    runProfileId: null,
    runDirectory: null,
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
}

export function insertRun(database: OrgSqliteDb, run: RunSeed): void {
  database
    .insert(runsTable)
    .values({
      runId: run.runId,
      orgId: run.orgId ?? ORG_1,
      threadId: run.threadId,
      agentName: 'agent',
      status: run.status,
      parentRunId: run.parentRunId ?? null,
      leaseExpiresAt: run.leaseExpiresAt ?? null,
      startedByUserId: run.startedByUserId ?? null,
      via: run.via ?? 'direct',
      onNodeId: run.onNodeId ?? null,
      createdAt: run.createdAt,
      updatedAt: run.createdAt,
    })
    .run();
}
