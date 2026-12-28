import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createFileAccessPolicy } from '../../domain/file-access/file-access-policy.factory.ts';
import { createDelegatedAccessResolver } from './delegated-run-access.ts';

const HOST = 'host-1';
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-delegated-refresh-')));
const PARENT_ROOT = join(BASE, 'parent-root');
const THREAD_DIR = join(BASE, 'thread');
const EXTERNAL = join(BASE, 'external');
const NOW = '2026-01-01T00:00:00.000Z';

afterAll(() => {
  rmSync(BASE, { recursive: true, force: true });
});

test('uses a fresh parent policy when delegated access is resolved again after an approval', async () => {
  const staleAsk = createFileAccessPolicy({
    rules: [],
    hostId: HOST,
    agentId: 'parent',
    primaryDirectory: PARENT_ROOT,
  });
  const freshAllow = createFileAccessPolicy({
    rules: [
      {
        agentId: 'parent',
        hostId: null,
        pathPattern: `${EXTERNAL}/**`,
        action: 'read',
        effect: 'allow',
      },
    ],
    hostId: HOST,
    agentId: 'parent',
    primaryDirectory: PARENT_ROOT,
  });
  let refreshes = 0;
  const resolver = createDelegatedAccessResolver(
    {
      orgId: 'org-1',
      agents: { findById: async () => ({ id: 'child', sharedSourceIds: [], sourceLevels: {} }) },
      sources: {
        findById: async () => null,
        findDefaultSource: async () => null,
      },
      sourceLocation: {
        resolve: async () => {
          throw new Error('not used');
        },
      },
      fileRules: {
        listForAgent: async () => [
          {
            id: 'rule-1',
            orgId: 'org-1',
            agentId: 'child',
            hostId: null,
            pathPattern: `${EXTERNAL}/**`,
            action: 'read',
            effect: 'allow',
            createdAt: NOW,
            updatedAt: NOW,
          },
        ],
      },
      layout: { orgDir: () => BASE, orgDataDir: () => join(BASE, 'data') },
      machineConfig: {
        get: () => ({ id: HOST, name: HOST, listen: '', token: '' }),
        set: () => {},
      },
    } as never,
    {
      agent: { id: 'parent', sharedSourceIds: [], sourceLevels: {} },
      paths: { cwd: PARENT_ROOT, threadDir: THREAD_DIR },
      fileAccess: staleAsk,
      refreshFileAccess: async () => {
        refreshes += 1;
        return freshAllow;
      },
    },
  );
  const access = await resolver({
    agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
  });
  expect(refreshes).toBe(1);
  expect(access.fileAccess({ path: join(EXTERNAL, 'a.txt'), action: 'read' }).decision).toBe(
    'allow',
  );
});
