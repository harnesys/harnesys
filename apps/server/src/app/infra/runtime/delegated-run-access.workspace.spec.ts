import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FileAccessPolicy } from 'harnesys';
import { createFileAccessPolicy } from '../../domain/file-access/file-access-policy.factory.ts';
import { createDelegatedAccessResolver } from './delegated-run-access.ts';

const HOST = 'host-1';
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-delegated-workspace-')));
const ORG_DIR = join(BASE, 'orgs', 'org-1');
const ORG_DATA = join(ORG_DIR, 'data');
const PARENT_ROOT = join(BASE, 'parent-root');
const THREAD_DIR = join(BASE, 'thread');
const EXTERNAL = join(BASE, 'external');

for (const dir of [PARENT_ROOT, THREAD_DIR, EXTERNAL, ORG_DATA]) {
  mkdirSync(dir, { recursive: true });
}

afterAll(() => {
  rmSync(BASE, { recursive: true, force: true });
});

function deps() {
  return {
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
    fileRules: { listForAgent: async () => [] },
    layout: { orgDir: () => ORG_DIR, orgDataDir: () => ORG_DATA },
    machineConfig: {
      get: () => ({ id: HOST, name: HOST, listen: '', token: '' }),
      set: () => {},
    },
  } as never;
}

function allowRoots(roots: readonly string[]): FileAccessPolicy {
  const rules = roots.flatMap((root) => [
    {
      agentId: 'parent',
      hostId: null,
      pathPattern: `${root}/**`,
      action: 'read' as const,
      effect: 'allow' as const,
    },
    {
      agentId: 'parent',
      hostId: null,
      pathPattern: `${root}/**`,
      action: 'edit' as const,
      effect: 'allow' as const,
    },
  ]);
  return createFileAccessPolicy({
    rules,
    hostId: HOST,
    agentId: 'parent',
    primaryDirectory: roots[0] ?? PARENT_ROOT,
  });
}

async function codeOf(run: Promise<unknown>): Promise<string | undefined> {
  try {
    await run;
  } catch (err) {
    return (err as { code?: string }).code;
  }
  return undefined;
}

describe('delegated workspace containment and access intersection', () => {
  test('container parents reject a symlinked workspace resolving outside the mounted dirs', async () => {
    const link = join(PARENT_ROOT, 'link-external');
    symlinkSync(EXTERNAL, link, 'dir');
    const resolver = createDelegatedAccessResolver(deps(), {
      agent: { id: 'parent', sharedSourceIds: [], sourceLevels: {} },
      paths: { cwd: PARENT_ROOT, threadDir: THREAD_DIR },
      fileAccess: allowRoots([PARENT_ROOT]),
      process: { kind: 'container', containerId: 'c1', orgId: 'org-1', workspaceKey: 'w1' },
    });
    const agent = { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } };
    expect(await codeOf(resolver({ agent, workspace: { kind: 'folder', path: link } }))).toBe(
      'spawn_workspace_container_unsupported',
    );
  });

  test('parent allow does not upgrade a child ask', async () => {
    const resolver = createDelegatedAccessResolver(deps(), {
      agent: { id: 'parent', sharedSourceIds: [], sourceLevels: {} },
      paths: { cwd: PARENT_ROOT, threadDir: THREAD_DIR },
      fileAccess: allowRoots([PARENT_ROOT, EXTERNAL]),
    });
    const access = await resolver({
      agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
    });
    expect(access.fileAccess({ path: join(EXTERNAL, 'a.txt'), action: 'read' }).decision).toBe(
      'ask',
    );
  });
});
