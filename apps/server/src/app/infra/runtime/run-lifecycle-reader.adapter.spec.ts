import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { openOrgSqlite } from '../org-sqlite/org-sqlite-session.ts';
import { runsTable, threadsTable } from '../org-sqlite/schema/index.ts';
import {
  sessionOfOrg,
  sessionProvider,
} from '../persistence/sqlite/persistence-session.fixture.ts';
import { RunLifecycleReaderAdapter } from './run-lifecycle-reader.adapter.ts';

const ORG_ID = 'org-1';
const THREAD_ID = 'thread-1';
const REQUESTED_AT = '2026-12-14T03:16:40.830Z';
const STARTED_AT = '2026-12-14T03:16:47.066Z';

let home: string | undefined;

function layoutOf(directory: string): HostFsLayoutPort {
  return {
    orgDbPath: (orgId: string) => join(directory, 'orgs', orgId, 'org.db'),
    ensureOrgDir: (orgId: string) => {
      mkdirSync(join(directory, 'orgs', orgId), { recursive: true });
    },
  } as HostFsLayoutPort;
}

function harnessOf() {
  home = mkdtempSync(join(tmpdir(), 'harnesys-run-reader-'));
  const handle = openOrgSqlite(layoutOf(home), ORG_ID);
  handle.db
    .insert(threadsTable)
    .values({
      id: THREAD_ID,
      orgId: ORG_ID,
      title: THREAD_ID,
      createdAt: REQUESTED_AT,
      updatedAt: REQUESTED_AT,
    })
    .run();
  return handle;
}

afterEach(() => {
  if (home !== undefined) {
    rmSync(home, { recursive: true, force: true });
    home = undefined;
  }
});

describe('run lifecycle reader', () => {
  test('reports the stored start time separately from the request time', async () => {
    const handle = harnessOf();
    handle.db
      .insert(runsTable)
      .values([
        {
          runId: 'run-queued',
          orgId: ORG_ID,
          threadId: THREAD_ID,
          agentName: 'Queue Runner',
          status: 'completed',
          startedAt: STARTED_AT,
          createdAt: REQUESTED_AT,
          updatedAt: STARTED_AT,
        },
        {
          runId: 'run-never-started',
          orgId: ORG_ID,
          threadId: THREAD_ID,
          agentName: 'Queue Runner',
          status: 'waiting',
          startedAt: null,
          createdAt: REQUESTED_AT,
          updatedAt: REQUESTED_AT,
        },
      ])
      .run();
    const reader = new RunLifecycleReaderAdapter(
      sessionProvider(new Map([[ORG_ID, sessionOfOrg(handle, ORG_ID)]])),
    );
    const runs = await reader.listByThread(ORG_ID, THREAD_ID);
    const queued = runs.find((run) => run.runId === 'run-queued');
    const waiting = runs.find((run) => run.runId === 'run-never-started');
    expect(queued?.createdAt).toBe(REQUESTED_AT);
    expect(queued?.startedAt).toBe(STARTED_AT);
    expect(waiting?.startedAt).toBeNull();
  });
});
