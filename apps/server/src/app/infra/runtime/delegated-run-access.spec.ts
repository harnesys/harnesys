import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentSourceLevel } from '@harnesys/contracts';
import type { FileAccessPolicy } from 'harnesys';
import type { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import { createFileAccessPolicy } from '../../domain/file-access/file-access-policy.factory.ts';
import type { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import type { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import {
  createDelegatedAccessResolver,
  type DelegatedAccessParent,
} from './delegated-run-access.ts';

const HOST = 'host-1';
const BASE = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-delegated-')));
const ORG_DIR = join(BASE, 'orgs', 'org-1');
const ORG_DATA = join(ORG_DIR, 'data');
const PARENT_ROOT = join(BASE, 'parent-root');
const THREAD_DIR = join(BASE, 'thread');
const EXTERNAL = join(BASE, 'external');
const SOURCE_ROOT = join(BASE, 'source-root');

for (const dir of [PARENT_ROOT, THREAD_DIR, EXTERNAL, SOURCE_ROOT, ORG_DATA]) {
  mkdirSync(dir, { recursive: true });
}

afterAll(() => {
  rmSync(BASE, { recursive: true, force: true });
});

function fakePort<T>(value: object): T {
  return value as T;
}

interface FakeAgent {
  id: string;
  sharedSourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
}

function deps(agentRecord: { current: FakeAgent }) {
  const layout = fakePort<HostFsLayoutPort>({
    orgDir: () => ORG_DIR,
    orgDataDir: () => ORG_DATA,
  });
  const machineConfig = fakePort<MachineConfigPort>({
    get: () => ({ id: HOST, name: HOST, listen: '', token: '' }),
    set: () => {},
  });
  const sources = fakePort<SourceRegistryPort>({
    findById: async (_orgId: string, sourceId: string) =>
      sourceId === 'src-a' ? { id: 'src-a', name: 'Source A', vcs: null } : null,
    findManagedWorkspace: async () => null,
  });
  const sourceLocation = fakePort<SourceLocationPort>({
    resolve: async (input: { sourceId: string }) => ({
      sourceId: input.sourceId,
      hostId: HOST,
      absoluteRoot: SOURCE_ROOT,
    }),
  });
  const fileRules = fakePort<FileAccessRulePort>({
    listForAgent: async () => [],
  });
  const agents = fakePort<AgentRegistryPort>({
    findById: async () => agentRecord.current,
  });
  return {
    orgId: 'org-1',
    agents,
    sources,
    sourceLocation,
    fileRules,
    layout,
    machineConfig,
  };
}

function parentOf(
  fileAccess: FileAccessPolicy,
  overrides: Partial<DelegatedAccessParent> = {},
): DelegatedAccessParent {
  return {
    agent: { id: 'parent', sharedSourceIds: [], sourceLevels: {} },
    paths: { cwd: PARENT_ROOT, threadDir: THREAD_DIR },
    fileAccess,
    ...overrides,
  };
}

function editable(root: string): FileAccessPolicy {
  return allowRoots([root]);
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

function editOnly(root: string): FileAccessPolicy {
  return createFileAccessPolicy({
    rules: [
      {
        agentId: 'parent',
        hostId: null,
        pathPattern: `${root}/**`,
        action: 'edit',
        effect: 'allow',
      },
    ],
    hostId: HOST,
    agentId: 'parent',
    primaryDirectory: PARENT_ROOT,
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

describe('createDelegatedAccessResolver workspace overrides', () => {
  test('an empty child inherits the parent shared source with edit access', async () => {
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      {
        ...parentOf(allowRoots([PARENT_ROOT, SOURCE_ROOT])),
        agent: { id: 'parent', sharedSourceIds: ['src-a'], sourceLevels: {} },
      },
    );
    const access = await resolver({
      agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
    });
    expect(access.paths).toBeUndefined();
    expect(access.warnings).toBeUndefined();
    expect(access.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'read' }).decision).toBe(
      'allow',
    );
    expect(access.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'edit' }).decision).toBe(
      'allow',
    );
  });

  test('accepts a thread workspace override without treating the protected thread dir as a folder', async () => {
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      parentOf(editable(PARENT_ROOT)),
    );
    const access = await resolver({
      agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
      workspace: { kind: 'thread' },
    });
    expect(access.paths?.cwd).toBe(realpathSync(THREAD_DIR));
    expect(access.paths?.threadDir).toBe(realpathSync(THREAD_DIR));
  });

  test('accepts source and worktree overrides at edit level and grants child reads', async () => {
    const worktrees = fakePort<RepositoryWorktreePort>({
      findById: async () => ({
        sourceId: 'src-a',
        hostId: HOST,
        state: 'ready',
      }),
    });
    const resolver = createDelegatedAccessResolver(
      {
        ...deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
        worktrees,
      },
      {
        ...parentOf(editOnly(SOURCE_ROOT)),
        agent: { id: 'parent', sharedSourceIds: ['src-a'], sourceLevels: {} },
      },
    );
    const agent = { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } };
    const source = await resolver({
      agent,
      workspace: { kind: 'source', sourceId: 'src-a' },
    });
    expect(source.paths?.cwd).toBe(realpathSync(SOURCE_ROOT));
    expect(source.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'read' }).decision).toBe(
      'allow',
    );
    expect(source.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'edit' }).decision).toBe(
      'allow',
    );
    const worktree = await resolver({
      agent,
      workspace: { kind: 'worktree', sourceId: 'src-a', worktreeId: 'wt-1' },
    });
    expect(worktree.paths?.cwd).toBe(realpathSync(SOURCE_ROOT));
  });

  test('accepts a folder inside the parent primary and keeps parent edit as write', async () => {
    const child = join(PARENT_ROOT, 'child');
    mkdirSync(child, { recursive: true });
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      parentOf(editable(PARENT_ROOT)),
    );
    const access = await resolver({
      agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
      workspace: { kind: 'folder', path: child },
    });
    expect(access.paths?.cwd).toBe(realpathSync(child));
    expect(access.paths?.write).toEqual([realpathSync(child)]);
    expect(access.paths?.allow).toEqual([join(THREAD_DIR, 'attachments'), realpathSync(child)]);
    expect(access.fileAccess({ path: join(child, 'file.txt'), action: 'read' }).decision).toBe(
      'allow',
    );
    expect(access.fileAccess({ path: join(child, 'file.txt'), action: 'edit' }).decision).toBe(
      'allow',
    );
  });

  test('rejects outside, protected and symlinked folders', async () => {
    mkdirSync(EXTERNAL, { recursive: true });
    mkdirSync(join(ORG_DATA, 'secret'), { recursive: true });
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      parentOf(editable(PARENT_ROOT)),
    );
    const agent = { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } };
    expect(await codeOf(resolver({ agent, workspace: { kind: 'folder', path: EXTERNAL } }))).toBe(
      'spawn_workspace_denied',
    );
    expect(
      await codeOf(
        resolver({
          agent,
          workspace: { kind: 'folder', path: join(ORG_DATA, 'secret') },
        }),
      ),
    ).toBe('spawn_workspace_denied');
    const link = join(PARENT_ROOT, 'link-out');
    symlinkSync(EXTERNAL, link);
    expect(await codeOf(resolver({ agent, workspace: { kind: 'folder', path: link } }))).toBe(
      'spawn_workspace_denied',
    );
  });

  test('parent edit denial makes the override read-only', async () => {
    const readOnlyParent = createFileAccessPolicy({
      rules: [
        {
          agentId: 'parent',
          hostId: null,
          pathPattern: `${SOURCE_ROOT}/**`,
          action: 'read',
          effect: 'allow',
        },
      ],
      hostId: HOST,
      agentId: 'parent',
      primaryDirectory: PARENT_ROOT,
    });
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      parentOf(readOnlyParent),
    );
    const access = await resolver({
      agent: { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } },
      workspace: { kind: 'folder', path: SOURCE_ROOT },
    });
    expect(access.paths?.write).toEqual([]);
    expect(access.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'read' }).decision).toBe(
      'allow',
    );
    expect(access.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'edit' }).decision).toBe(
      'deny',
    );
  });

  test('reads the live child record on every spawn and clips stale grants', async () => {
    const record: { current: FakeAgent } = {
      current: { id: 'child', sharedSourceIds: ['src-a', 'src-old'], sourceLevels: {} },
    };
    const resolver = createDelegatedAccessResolver(deps(record), {
      ...parentOf(allowRoots([PARENT_ROOT, SOURCE_ROOT])),
      agent: { id: 'parent', sharedSourceIds: ['src-a'], sourceLevels: {} },
    });
    const agent = { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } };
    const first = await resolver({ agent });
    expect(first.warnings).toEqual([
      'child source grant "src-old" clipped: the parent run does not share it',
    ]);
    expect(first.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'edit' }).decision).toBe(
      'allow',
    );
    record.current = {
      id: 'child',
      sharedSourceIds: ['src-a'],
      sourceLevels: { 'src-a': 'read' },
    };
    const second = await resolver({ agent });
    expect(second.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'read' }).decision).toBe(
      'allow',
    );
    expect(second.fileAccess({ path: join(SOURCE_ROOT, 'a.txt'), action: 'edit' }).decision).toBe(
      'deny',
    );
  });

  test('container parents reject overrides outside the mounted primary and thread dirs', async () => {
    const inside = join(PARENT_ROOT, 'inside');
    mkdirSync(inside, { recursive: true });
    const resolver = createDelegatedAccessResolver(
      deps({ current: { id: 'child', sharedSourceIds: [], sourceLevels: {} } }),
      parentOf(editable(PARENT_ROOT), {
        process: { kind: 'container', containerId: 'c1', orgId: 'org-1', workspaceKey: 'w1' },
      }),
    );
    const agent = { id: 'child', prompts: {}, graph: { nodes: {}, edges: [] } };
    expect(await codeOf(resolver({ agent, workspace: { kind: 'folder', path: EXTERNAL } }))).toBe(
      'spawn_workspace_container_unsupported',
    );
    const access = await resolver({ agent, workspace: { kind: 'folder', path: inside } });
    expect(access.paths?.cwd).toBe(realpathSync(inside));
  });
});
