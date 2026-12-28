import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { GitVcsPort } from '../../domain/source/git-vcs.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  type GitCheckedOutBranch,
  SourceDriverPort,
} from '../../domain/source/source-driver.port.ts';
import {
  type MaterializationRecord,
  SourceMaterializationPort,
} from '../../domain/source/source-materialization.port.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import { WorkerContentHandler } from './worker-content.handler.ts';

const HOST_ID = 'host-worker-1';
const ORG_A = 'org-alpha';
const ORG_B = 'org-beta';
const SRC_A = 'source-alpha';
const SRC_B = 'source-beta';
const WT_A_REGISTERED = 'wt-alpha-registered';
const WT_A_STANDALONE = 'wt-alpha-standalone';
const WT_B = 'wt-beta';

function decodeBody(result: { body: string }): Record<string, unknown> {
  return JSON.parse(Buffer.from(result.body, 'base64').toString('utf8')) as Record<string, unknown>;
}

function makeMat(orgId: string, sourceId: string, localPath: string): MaterializationRecord {
  const now = new Date().toISOString();
  return {
    orgId,
    sourceId,
    hostId: HOST_ID,
    origin: 'managed',
    localPath,
    pathKey: sourcePathKey(localPath),
    layoutVersion: 2,
    operationId: `op-${sourceId}`,
    state: 'ready',
    lastError: null,
    revision: 1,
    updatedAt: now,
    lastConflictPaths: [],
    refreshRequired: false,
  };
}

function makeWt(id: string, orgId: string, sourceId: string, path: string): RepositoryWorktree {
  const now = new Date().toISOString();
  return {
    id,
    orgId,
    sourceId,
    hostId: HOST_ID,
    branch: 'feature',
    baseCommit: 'abc123',
    path,
    pathKey: sourcePathKey(path),
    isPrimary: false,
    layoutVersion: 2,
    state: 'ready',
    activeRunId: null,
    operationId: `op-${id}`,
    issueId: null,
    lastErrorCode: null,
    createdAt: now,
    updatedAt: now,
  };
}

describe('WorkerContentHandler containment', () => {
  let sandbox: string;
  let layout: HostFsLayoutAdapter;
  let orgASourceDir: string;
  let orgBSourceDir: string;
  let orgARegisteredWtDir: string;
  let orgAStandaloneWtDir: string;
  let orgBWtDir: string;
  let unregisteredDir: string;
  let handler: WorkerContentHandler;

  beforeEach(() => {
    sandbox = mkdtempSync(join(existsSync('/tmp') ? '/tmp' : tmpdir(), 'harnesys-worker-content-'));
    layout = new HostFsLayoutAdapter({
      harnesys: { home: join(sandbox, 'harnesys-home') },
    } as AppConfig);
    layout.ensureHome();
    layout.ensureOrgDir(ORG_A);
    layout.ensureOrgDir(ORG_B);
    layout.ensureOrgSourcesDir(ORG_A);
    layout.ensureOrgSourcesDir(ORG_B);
    layout.ensureNodesDir();
    layout.ensureRunDir();
    writeFileSync(layout.orgDbPath(ORG_B), 'victim-org-db');

    orgASourceDir = join(layout.orgSourcesDir(ORG_A), 'repo-a');
    orgBSourceDir = join(layout.orgSourcesDir(ORG_B), 'repo-b');
    orgARegisteredWtDir = join(layout.orgSourcesDir(ORG_A), 'repo-a.feature');
    orgAStandaloneWtDir = join(layout.orgSourcesDir(ORG_A), 'repo-a.standalone');
    orgBWtDir = join(layout.orgSourcesDir(ORG_B), 'repo-b.feature');
    unregisteredDir = join(sandbox, 'unregistered-dir');
    for (const dir of [
      orgASourceDir,
      orgBSourceDir,
      orgARegisteredWtDir,
      orgAStandaloneWtDir,
      orgBWtDir,
      unregisteredDir,
    ]) {
      mkdirSync(dir, { recursive: true });
    }
    writeFileSync(join(orgASourceDir, 'hello.txt'), 'from-org-a');
    writeFileSync(join(orgBSourceDir, 'secret.txt'), 'from-org-b');
    writeFileSync(join(orgARegisteredWtDir, 'wt.txt'), 'registered-wt');
    writeFileSync(join(orgAStandaloneWtDir, 'standalone.txt'), 'standalone-wt');
    writeFileSync(join(orgBWtDir, 'beta.txt'), 'beta-wt');
    writeFileSync(join(unregisteredDir, 'outside.txt'), 'outside');

    const mats = new Map<string, MaterializationRecord>([
      [`${ORG_A}:${SRC_A}:${HOST_ID}`, makeMat(ORG_A, SRC_A, orgASourceDir)],
      [`${ORG_B}:${SRC_B}:${HOST_ID}`, makeMat(ORG_B, SRC_B, orgBSourceDir)],
    ]);
    const wts = new Map<string, RepositoryWorktree>([
      [`${ORG_A}:${WT_A_REGISTERED}`, makeWt(WT_A_REGISTERED, ORG_A, SRC_A, orgARegisteredWtDir)],
      [`${ORG_B}:${WT_B}`, makeWt(WT_B, ORG_B, SRC_B, orgBWtDir)],
    ]);
    const checkedOut = new Map<string, GitCheckedOutBranch[]>([
      [
        realpathSync(orgASourceDir),
        [
          { path: orgASourceDir, branch: 'main', head: '1111111' },
          { path: orgAStandaloneWtDir, branch: 'standalone', head: '2222222' },
        ],
      ],
    ]);

    handler = new WorkerContentHandler(
      Object.assign(Object.create(GitVcsPort.prototype), { probe: async () => null }),
      Object.assign(Object.create(SourceMaterializationPort.prototype), {
        find: async (orgId: string, sourceId: string, hostId: string) =>
          mats.get(`${orgId}:${sourceId}:${hostId}`) ?? null,
      }),
      Object.assign(Object.create(RepositoryWorktreePort.prototype), {
        findById: async (orgId: string, wtId: string) => wts.get(`${orgId}:${wtId}`) ?? null,
      }),
      Object.assign(Object.create(SourceDriverPort.prototype), {
        listCheckedOutBranches: async (repoPath: string) =>
          checkedOut.get(realpathSync(repoPath)) ?? [],
      }),
      Object.assign(Object.create(MachineConfigPort.prototype), {
        get: () => ({ id: HOST_ID }),
      }),
      layout,
    );
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  test('rejects blank orgId and allows registered org source root', async () => {
    const blank = await handler.handle(
      '   ',
      JSON.stringify({
        op: 'read',
        sourceId: SRC_A,
        sourcePath: orgASourceDir,
        relPath: 'hello.txt',
      }),
    );
    expect(blank.status).toBe(403);

    const ok = await handler.handle(
      ORG_A,
      JSON.stringify({
        op: 'read',
        sourceId: SRC_A,
        sourcePath: orgASourceDir,
        relPath: 'hello.txt',
      }),
    );
    expect(ok.status).toBe(200);
    expect(Buffer.from(decodeBody(ok).bytesBase64 as string, 'base64').toString('utf8')).toBe(
      'from-org-a',
    );
  });

  test('rejects unregistered sourcePath, cross-org sourcePath, and symlink escapes', async () => {
    const symlinkToOrgB = join(sandbox, 'link-to-org-b');
    symlinkSync(orgBSourceDir, symlinkToOrgB);
    const attacks = [
      { op: 'read', sourceId: SRC_A, sourcePath: unregisteredDir, relPath: 'outside.txt' },
      { op: 'read', sourceId: SRC_A, sourcePath: orgBSourceDir, relPath: 'secret.txt' },
      { op: 'read', sourceId: SRC_B, sourcePath: orgBSourceDir, relPath: 'secret.txt' },
      { op: 'read', sourceId: SRC_A, sourcePath: symlinkToOrgB, relPath: 'secret.txt' },
      { op: 'tree', sourceId: SRC_A, sourcePath: '/etc', relPath: '' },
    ];
    for (const payload of attacks) {
      const res = await handler.handle(ORG_A, JSON.stringify(payload));
      expect(res.status).toBe(403);
    }
  });

  test('allows registered and standalone git worktrees while rejecting cross-org worktrees', async () => {
    const reg = await handler.handle(
      ORG_A,
      JSON.stringify({
        op: 'read',
        sourceId: SRC_A,
        sourcePath: orgASourceDir,
        worktreeId: WT_A_REGISTERED,
        worktreePath: orgARegisteredWtDir,
        relPath: 'wt.txt',
      }),
    );
    expect(reg.status).toBe(200);
    expect(Buffer.from(decodeBody(reg).bytesBase64 as string, 'base64').toString('utf8')).toBe(
      'registered-wt',
    );

    const standalone = await handler.handle(
      ORG_A,
      JSON.stringify({
        op: 'read',
        sourceId: SRC_A,
        sourcePath: orgASourceDir,
        worktreeId: WT_A_STANDALONE,
        worktreePath: orgAStandaloneWtDir,
        relPath: 'standalone.txt',
      }),
    );
    expect(standalone.status).toBe(200);
    expect(
      Buffer.from(decodeBody(standalone).bytesBase64 as string, 'base64').toString('utf8'),
    ).toBe('standalone-wt');

    const rejected = [
      { worktreeId: WT_B, worktreePath: orgBWtDir, relPath: 'beta.txt' },
      { worktreeId: 'wt-unknown', worktreePath: unregisteredDir, relPath: 'outside.txt' },
      { worktreeId: WT_A_REGISTERED, worktreePath: unregisteredDir, relPath: 'outside.txt' },
    ];
    for (const extra of rejected) {
      const res = await handler.handle(
        ORG_A,
        JSON.stringify({ op: 'read', sourceId: SRC_A, sourcePath: orgASourceDir, ...extra }),
      );
      expect(res.status).toBe(403);
    }
  });

  test('executeHostOp allows legitimate browsing and mkdir while rejecting protected paths', async () => {
    const browseOk = await handler.handle(
      ORG_A,
      JSON.stringify({ op: 'list-dirs', absolutePath: sandbox }),
    );
    expect(browseOk.status).toBe(200);
    const listing = decodeBody(browseOk) as { entries: Array<{ name: string; path: string }> };
    expect(listing.entries.some((entry) => entry.name === 'unregistered-dir')).toBe(true);
    expect(listing.entries.some((entry) => entry.name === 'harnesys-home')).toBe(false);

    const browseOwn = await handler.handle(
      ORG_A,
      JSON.stringify({ op: 'list-dirs', absolutePath: layout.orgSourcesDir(ORG_A) }),
    );
    expect(browseOwn.status).toBe(200);

    for (const dir of [
      join(unregisteredDir, 'created-sub'),
      join(layout.orgSourcesDir(ORG_A), 'new-source'),
    ]) {
      const mk = await handler.handle(
        ORG_A,
        JSON.stringify({ op: 'mkdir-dir', absolutePath: dir }),
      );
      expect(mk.status).toBe(200);
      expect(existsSync(dir)).toBe(true);
    }
    const assertOk = await handler.handle(
      ORG_A,
      JSON.stringify({ op: 'assert-dir', absolutePath: unregisteredDir }),
    );
    expect(assertOk.status).toBe(200);

    const symlinkToNodes = join(sandbox, 'link-to-nodes');
    symlinkSync(layout.nodesDir(), symlinkToNodes);
    const protectedPaths = [
      layout.home(),
      layout.orgDir(ORG_B),
      layout.orgDir(ORG_A),
      layout.orgSourcesDir(ORG_B),
      layout.nodesDir(),
      layout.runDir(),
      join(homedir(), '.ssh'),
      '~/.ssh',
      '/etc',
      symlinkToNodes,
    ];
    for (const target of protectedPaths) {
      for (const op of ['list-dirs', 'assert-dir'] as const) {
        const res = await handler.handle(ORG_A, JSON.stringify({ op, absolutePath: target }));
        expect(res.status).toBe(403);
        expect(decodeBody(res).errorCode).toBe('SOURCE_PATH_PROTECTED');
      }
      const child = join(target, 'should-not-exist');
      const mkRes = await handler.handle(
        ORG_A,
        JSON.stringify({ op: 'mkdir-dir', absolutePath: child }),
      );
      expect(mkRes.status).toBe(403);
      expect(decodeBody(mkRes).errorCode).toBe('SOURCE_PATH_PROTECTED');
      if (!target.startsWith('~')) {
        expect(existsSync(child)).toBe(false);
      }
    }
  });
});
