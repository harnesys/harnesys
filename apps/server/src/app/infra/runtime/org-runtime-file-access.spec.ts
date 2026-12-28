import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FileAccessRulePort } from '../../domain/file-access/file-access-rule.port.ts';
import type { FileRuleRecord } from '../../domain/file-access/file-access-rule.ts';
import { resolveWorkspaceRoot, runTargetFileAccess } from './org-runtime-file-access.ts';
import { StubSourceLocation, StubSources } from './prepare-org-target.fakes.ts';

function record(overrides: Partial<FileRuleRecord>): FileRuleRecord {
  return {
    id: crypto.randomUUID(),
    orgId: 'org-1',
    agentId: null,
    hostId: null,
    pathPattern: '/data/**',
    action: 'read',
    effect: 'allow',
    createdAt: '2026-10-22T00:00:00.000Z',
    updatedAt: '2026-10-22T00:00:00.000Z',
    ...overrides,
  };
}

class FakeRules extends FileAccessRulePort {
  readonly calls: { orgId: string; agentId: string }[] = [];

  constructor(private readonly records: FileRuleRecord[]) {
    super();
  }

  async list(): Promise<[]> {
    return [];
  }

  async listForAgent(orgId: string, agentId: string): Promise<FileRuleRecord[]> {
    this.calls.push({ orgId, agentId });
    return this.records;
  }

  async insert(): Promise<never> {
    throw new Error('not used');
  }

  async remove(): Promise<void> {
    throw new Error('not used');
  }
}

describe('runTargetFileAccess', () => {
  test('merges rules, filters hosts, auto-allows primary, snapshots at prepare', async () => {
    const records: FileRuleRecord[] = [
      record({ pathPattern: '/data/shared/**' }),
      record({ agentId: 'agent-1', pathPattern: '/data/secret/**', effect: 'deny' }),
      record({ hostId: 'host-2', pathPattern: '/mnt/**' }),
    ];
    const rules = new FakeRules(records);
    const policy = await runTargetFileAccess(
      {
        orgId: 'org-1',
        fileRules: rules,
        sources: new StubSources(),
        sourceLocation: new StubSourceLocation('/data/sources/s1'),
      },
      {
        agent: { id: 'agent-1', sharedSourceIds: [], sourceLevels: {} },
        paths: { threadDir: '/data/threads/t1' },
        runtime: { hostId: 'host-1', primaryDirectory: '/primary', primaryKind: 'source' },
      },
    );

    expect(rules.calls).toEqual([{ orgId: 'org-1', agentId: 'agent-1' }]);
    expect(policy({ path: '/primary/sub/file.txt', action: 'read' })).toEqual({
      decision: 'allow',
    });
    expect(policy({ path: '/data/shared/file.txt', action: 'read' })).toEqual({
      decision: 'allow',
    });
    expect(policy({ path: '/data/secret/x.txt', action: 'read' }).decision).toBe('deny');
    expect(policy({ path: '/mnt/file.txt', action: 'read' })).toEqual({
      decision: 'ask',
      subject: { file: { path: '/mnt/file.txt', action: 'read' } },
    });

    records.push(record({ pathPattern: '/newly/**' }));
    expect(policy({ path: '/newly/added.txt', action: 'read' })).toEqual({
      decision: 'ask',
      subject: { file: { path: '/newly/added.txt', action: 'read' } },
    });
  });

  test('outside-roots read asks, read-level source allows reads, outside-roots edit denies', async () => {
    const policy = await runTargetFileAccess(
      {
        orgId: 'org-1',
        fileRules: new FakeRules([]),
        sources: new StubSources(),
        sourceLocation: new StubSourceLocation('/data/sources/s1'),
      },
      {
        agent: {
          id: 'agent-1',
          sharedSourceIds: ['src-1'],
          sourceLevels: { 'src-1': 'read' },
        },
        paths: { threadDir: '/data/threads/t1' },
        runtime: { hostId: 'host-1', primaryDirectory: '/primary', primaryKind: 'source' },
      },
    );

    expect(policy({ path: '/data/sources/s1/file.txt', action: 'read' })).toEqual({
      decision: 'allow',
    });
    expect(policy({ path: '/Users/mike/Desktop/report.md', action: 'read' })).toEqual({
      decision: 'ask',
      subject: { file: { path: '/Users/mike/Desktop/report.md', action: 'read' } },
    });
    const denied = policy({ path: '/Users/mike/Desktop/report.md', action: 'edit' });
    expect(denied.decision).toBe('deny');
    const reason = denied.decision === 'deny' ? denied.reason : '';
    expect(reason).toContain('/Users/mike/Desktop/report.md is outside the allowed roots');
    expect(reason).toContain('agent settings, Sources');
  });

  test('folder primary asks by default and allows when primaryAllows is set', async () => {
    const deps = {
      orgId: 'org-1',
      fileRules: new FakeRules([]),
      sources: new StubSources(),
      sourceLocation: new StubSourceLocation('/data/sources/s1'),
    };
    const agent = { id: 'agent-1', sharedSourceIds: [], sourceLevels: {} };
    const defaultPolicy = await runTargetFileAccess(deps, {
      agent,
      paths: { threadDir: '/data/threads/t1' },
      runtime: {
        hostId: 'host-1',
        primaryDirectory: '/tmp/eval-workspace',
        primaryKind: 'directory',
      },
    });
    expect(defaultPolicy({ path: '/tmp/eval-workspace/src/a.js', action: 'read' })).toEqual({
      decision: 'ask',
      subject: { file: { path: '/tmp/eval-workspace/src/a.js', action: 'read' } },
    });
    const trustedPolicy = await runTargetFileAccess(deps, {
      agent,
      paths: { threadDir: '/data/threads/t1' },
      runtime: {
        hostId: 'host-1',
        primaryDirectory: '/tmp/eval-workspace',
        primaryKind: 'directory',
        primaryAllows: true,
      },
    });
    expect(trustedPolicy({ path: '/tmp/eval-workspace/src/a.js', action: 'read' })).toEqual({
      decision: 'allow',
    });
    expect(trustedPolicy({ path: '/tmp/eval-workspace/src/a.js', action: 'edit' })).toEqual({
      decision: 'allow',
    });
    expect(trustedPolicy({ path: '/tmp/eval-workspace/.env', action: 'read' })).toEqual({
      decision: 'ask',
      subject: { file: { path: '/tmp/eval-workspace/.env', action: 'read' } },
    });
  });
});

describe('resolveWorkspaceRoot', () => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'harnesys-workspace-root-')));
  const sourceRoot = join(base, 'source');
  const insideDir = join(sourceRoot, 'inside');
  const outsideDir = join(base, 'outside');
  mkdirSync(insideDir, { recursive: true });
  mkdirSync(outsideDir, { recursive: true });
  symlinkSync(outsideDir, join(sourceRoot, 'escape'), 'dir');

  afterAll(() => {
    rmSync(base, { recursive: true, force: true });
  });

  function deps() {
    return {
      orgId: 'org-1',
      sources: {
        findById: async () => ({ id: 'src-1', name: 'source', vcs: 'git' }),
      },
      sourceLocation: new StubSourceLocation(sourceRoot),
      worktrees: {
        findById: async () => ({
          id: 'wt-1',
          sourceId: 'src-1',
          state: 'ready',
          hostId: 'host-1',
        }),
      },
      layout: {} as never,
    } as never;
  }

  async function rejectionCode(run: Promise<unknown>): Promise<string | undefined> {
    try {
      await run;
    } catch (err) {
      return (err as { code?: string }).code;
    }
    return undefined;
  }

  test('source subpath symlink escaping the source root is denied', async () => {
    const run = resolveWorkspaceRoot(
      deps(),
      { kind: 'source', sourceId: 'src-1', subpath: 'escape' },
      'host-1',
      join(base, 'thread'),
    );
    expect(await rejectionCode(run)).toBe('spawn_workspace_denied');
  });

  test('worktree subpath symlink escaping the worktree root is denied', async () => {
    const run = resolveWorkspaceRoot(
      deps(),
      { kind: 'worktree', sourceId: 'src-1', worktreeId: 'wt-1', subpath: 'escape' },
      'host-1',
      join(base, 'thread'),
    );
    expect(await rejectionCode(run)).toBe('spawn_workspace_denied');
  });

  test('source subpath inside the root resolves to the canonical directory', async () => {
    const resolved = await resolveWorkspaceRoot(
      deps(),
      { kind: 'source', sourceId: 'src-1', subpath: 'inside' },
      'host-1',
      join(base, 'thread'),
    );
    expect(resolved?.cwd).toBe(insideDir);
    expect(resolved?.primaryKind).toBe('source');
  });
});
