import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException, ValidationException } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import {
  ContentNotFoundException,
  ContentPathEscapeException,
} from '../../domain/content/content.error.ts';
import type { OrgContentPort } from '../../domain/content/org-content.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { type HostConfig, MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import { sourcePathKey } from '../../domain/source/source-path.ts';
import {
  type SourcePathEntry,
  SourcePathRegistryPort,
} from '../../domain/source/source-path-registry.port.ts';
import { LocalContentFs } from '../../infra/content/local-content-fs.ts';
import { importContent } from '../../infra/content/local-content-ops.ts';
import { HostFsLayoutAdapter } from '../../infra/fs-layout/host-fs-layout.adapter.ts';
import type { ContentTreeCache } from './content-tree-cache.ts';
import { ImportPathsUseCase } from './import-paths.use-case.ts';

const ORG_ID = 'org-alpha';
const OTHER_ORG_ID = 'org-victim';
const HOST_ID = 'host-local';
const SOURCE_A = 'src-a';
const SOURCE_B = 'src-b';

class StubMachineConfig extends MachineConfigPort {
  private host: HostConfig = {
    id: HOST_ID,
    name: 'Local Host',
    listen: '127.0.0.1:47474',
    token: 'tok',
  };
  override get(): HostConfig {
    return this.host;
  }
  override set(host: HostConfig): void {
    this.host = host;
  }
}

class StubSourcePathRegistry extends SourcePathRegistryPort {
  constructor(private readonly byOrg: Map<string, SourcePathEntry[]>) {
    super();
  }
  override async listPaths(orgId: string): Promise<SourcePathEntry[]> {
    return this.byOrg.get(orgId) ?? [];
  }
  override async assertAvailable(): Promise<void> {}
}

function createFakeContentPort(sourceRoots: Map<string, string>): OrgContentPort {
  const fs = new LocalContentFs();
  const partial: Pick<OrgContentPort, 'stat' | 'importPaths' | 'remove'> = {
    async stat(_orgId: string, sourceId: string, relPath: string) {
      const root = sourceRoots.get(sourceId);
      if (!root) {
        throw new Error(`unknown source ${sourceId}`);
      }
      const st = await fs.stat(join(root, relPath));
      if (st === null) {
        throw new ContentNotFoundException(relPath);
      }
      return {
        path: relPath,
        type: st.type === 'dir' ? 'dir' : 'file',
        size: st.size,
        mtime: new Date(st.mtimeMs).toISOString(),
        etag: '"test"',
      };
    },
    async importPaths(_orgId: string, sourceId: string, fromAbs: string, toRel: string) {
      const root = sourceRoots.get(sourceId);
      if (!root) {
        throw new Error(`unknown source ${sourceId}`);
      }
      await importContent(fs, root, fromAbs, toRel);
    },
    async remove(_orgId: string, sourceId: string, relPath: string) {
      const root = sourceRoots.get(sourceId);
      if (root) {
        await fs.remove(join(root, relPath), { recursive: true });
      }
    },
  };
  return partial as OrgContentPort;
}

function makeEntry(
  path: string,
  sourceId: string,
  kind: 'source' | 'worktree' = 'source',
  worktreeId: string | null = null,
): SourcePathEntry {
  return { path, pathKey: sourcePathKey(path), kind, sourceId, worktreeId, state: 'ready' };
}

function principalOf(isHostAdmin: boolean): UserPrincipal {
  return {
    kind: 'user',
    userId: isHostAdmin ? 'user-admin' : 'user-member',
    orgId: ORG_ID,
    capabilities: isHostAdmin
      ? ['source.read', 'source.write', 'host.promote']
      : ['source.read', 'source.write'],
    isHostAdmin,
  };
}

describe('ImportPathsUseCase', () => {
  let sandbox: string;
  let homeDir: string;
  let layout: HostFsLayoutAdapter;
  let sourceARoot: string;
  let sourceBRoot: string;
  let worktreeRoot: string;
  let hostClipboardDir: string;
  let useCase: ImportPathsUseCase;

  beforeEach(() => {
    const base = existsSync('/tmp') ? '/tmp' : tmpdir();
    sandbox = mkdtempSync(join(base, 'harnesys-import-uc-'));
    homeDir = join(sandbox, 'harnesys-home');
    layout = new HostFsLayoutAdapter({ harnesys: { home: homeDir } } as AppConfig);
    layout.ensureHome();
    layout.ensureOrgDir(ORG_ID);
    layout.ensureOrgDir(OTHER_ORG_ID);
    layout.ensureOrgSourcesDir(ORG_ID);
    layout.ensureOrgSourcesDir(OTHER_ORG_ID);
    layout.ensureNodesDir();
    layout.ensureRunDir();
    writeFileSync(layout.identityDbPath(), 'identity-db');
    writeFileSync(layout.orgDbPath(OTHER_ORG_ID), 'victim-org-db');

    sourceARoot = join(layout.orgSourcesDir(ORG_ID), 'repo-a');
    sourceBRoot = join(layout.orgSourcesDir(ORG_ID), 'repo-b');
    worktreeRoot = join(layout.orgSourcesDir(ORG_ID), 'repo-a.feat-1');
    hostClipboardDir = join(sandbox, 'clipboard');
    for (const dir of [sourceARoot, sourceBRoot, worktreeRoot, hostClipboardDir]) {
      mkdirSync(dir, { recursive: true });
    }

    const siblingSource = join(layout.orgSourcesDir(OTHER_ORG_ID), 'victim-repo');
    mkdirSync(siblingSource, { recursive: true });
    writeFileSync(join(siblingSource, 'secret.txt'), 'victim-secret');

    const byOrg = new Map<string, SourcePathEntry[]>([
      [
        ORG_ID,
        [
          makeEntry(sourceARoot, SOURCE_A),
          makeEntry(sourceBRoot, SOURCE_B),
          makeEntry(worktreeRoot, SOURCE_A, 'worktree', 'wt-1'),
        ],
      ],
      [OTHER_ORG_ID, [makeEntry(siblingSource, 'src-victim')]],
    ]);

    const content = createFakeContentPort(
      new Map([
        [SOURCE_A, sourceARoot],
        [SOURCE_B, sourceBRoot],
      ]),
    );
    const treeCache: Pick<ContentTreeCache, 'invalidateSource'> = { invalidateSource() {} };
    useCase = new ImportPathsUseCase(
      content,
      treeCache as ContentTreeCache,
      layout,
      new StubSourcePathRegistry(byOrg),
      new StubMachineConfig(),
    );
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  function runSingle(fromAbs: string, toRel: string, isHostAdmin: boolean, isLoopback: boolean) {
    return useCase.execute({
      orgId: ORG_ID,
      sourceId: SOURCE_B,
      items: [{ fromAbs, toRel }],
      principal: principalOf(isHostAdmin),
      isLoopback,
    });
  }

  test('non-host-admin org member cannot import /etc/passwd, sibling org dir, or arbitrary host dir', async () => {
    const arbitraryFile = join(hostClipboardDir, 'host.txt');
    writeFileSync(arbitraryFile, 'host-data');
    const siblingSecret = join(layout.orgSourcesDir(OTHER_ORG_ID), 'victim-repo', 'secret.txt');

    for (const fromAbs of [
      '/etc/passwd',
      layout.orgDbPath(OTHER_ORG_ID),
      siblingSecret,
      layout.identityDbPath(),
      arbitraryFile,
    ]) {
      await expect(runSingle(fromAbs, 'stolen.txt', false, true)).rejects.toBeInstanceOf(
        ForbiddenException,
      );
    }
    expect(existsSync(join(sourceBRoot, 'stolen.txt'))).toBe(false);
  });

  test('non-host-admin org member cannot import a symlink inside an org source that escapes outside', async () => {
    const outsideFile = join(hostClipboardDir, 'outside.txt');
    writeFileSync(outsideFile, 'outside-secret');
    const escapeLink = join(sourceARoot, 'escape.txt');
    symlinkSync(outsideFile, escapeLink);

    await expect(runSingle(escapeLink, 'escape.txt', false, false)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  test('org member can import from another source or worktree owned by the same org', async () => {
    const sourceFile = join(sourceARoot, 'readme.md');
    writeFileSync(sourceFile, 'hello from source A');
    const wtFile = join(worktreeRoot, 'feature.txt');
    writeFileSync(wtFile, 'hello from worktree');

    const result = await useCase.execute({
      orgId: ORG_ID,
      sourceId: SOURCE_B,
      items: [
        { fromAbs: sourceFile, toRel: 'imported/readme.md' },
        { fromAbs: wtFile, toRel: 'imported/feature.txt' },
      ],
      principal: principalOf(false),
      isLoopback: false,
    });

    expect(result.imported).toEqual([
      { fromAbs: sourceFile, toRel: 'imported/readme.md' },
      { fromAbs: wtFile, toRel: 'imported/feature.txt' },
    ]);
    expect(readFileSync(join(sourceBRoot, 'imported', 'readme.md'), 'utf8')).toBe(
      'hello from source A',
    );
    expect(readFileSync(join(sourceBRoot, 'imported', 'feature.txt'), 'utf8')).toBe(
      'hello from worktree',
    );
  });

  test('host-admin on loopback can import normal non-protected host files', async () => {
    const clipboardFile = join(hostClipboardDir, 'photo.txt');
    writeFileSync(clipboardFile, 'clipboard-payload');

    const result = await runSingle(clipboardFile, 'clipboard/photo.txt', true, true);
    expect(result.imported).toEqual([{ fromAbs: clipboardFile, toRel: 'clipboard/photo.txt' }]);
    expect(readFileSync(join(sourceBRoot, 'clipboard', 'photo.txt'), 'utf8')).toBe(
      'clipboard-payload',
    );
  });

  test('host-admin NOT on loopback cannot import arbitrary host files outside org sources', async () => {
    const clipboardFile = join(hostClipboardDir, 'remote.txt');
    writeFileSync(clipboardFile, 'host-payload');

    await expect(
      runSingle(clipboardFile, 'clipboard/remote.txt', true, false),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('host-admin on loopback cannot import protected paths (~/.ssh, HARNESYS_HOME, /etc, sibling org)', async () => {
    const symlinkToEtc = join(hostClipboardDir, 'etc-link');
    symlinkSync('/etc/passwd', symlinkToEtc);
    const symlinkToIdentity = join(hostClipboardDir, 'id-link');
    symlinkSync(layout.identityDbPath(), symlinkToIdentity);

    for (const fromAbs of [
      join(homedir(), '.ssh'),
      join(homedir(), '.ssh', 'id_ed25519'),
      homedir(),
      homeDir,
      layout.identityDbPath(),
      layout.runDir(),
      layout.orgDir(OTHER_ORG_ID),
      layout.orgDbPath(OTHER_ORG_ID),
      '/etc',
      '/etc/passwd',
      symlinkToEtc,
      symlinkToIdentity,
    ]) {
      await expect(runSingle(fromAbs, 'blocked.txt', true, true)).rejects.toBeInstanceOf(
        SourcePathProtectedException,
      );
    }
  });

  test('rejects importing a directory that contains an escaping symlink and cleans up destination', async () => {
    const clipDir = join(hostClipboardDir, 'bundle');
    mkdirSync(clipDir, { recursive: true });
    writeFileSync(join(clipDir, 'ok.txt'), 'safe');
    symlinkSync('/etc/passwd', join(clipDir, 'evil'));

    await expect(runSingle(clipDir, 'bundle', true, true)).rejects.toBeInstanceOf(
      ContentPathEscapeException,
    );
    expect(existsSync(join(sourceBRoot, 'bundle'))).toBe(false);
  });

  test('rejects NUL bytes and non-absolute fromAbs paths', async () => {
    for (const fromAbs of ['relative/path.txt', `${sourceARoot}/a\0b`]) {
      await expect(runSingle(fromAbs, 'dest.txt', true, true)).rejects.toBeInstanceOf(
        ValidationException,
      );
    }
  });
});
