// biome-ignore-all lint/style/noExcessiveLinesPerFile: adapter security, Windows shape, and path-key regression tests share one spec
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
import { dirname, join, posix, win32 } from 'node:path';
import type { AppConfig } from '../../../config.schema.ts';
import {
  SourcePathInvalidException,
  SourcePathProtectedException,
} from '../../domain/source/source.error.ts';
import { isSameOrNestedPath, sourcePathKey } from '../../domain/source/source-path.ts';
import { SourcePathOwnerPort } from '../../domain/source/source-path-owner.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { HostFsLayoutAdapter } from '../fs-layout/host-fs-layout.adapter.ts';
import {
  assertSourcePathShape,
  SourceDestinationLocalAdapter,
} from './source-destination.local.adapter.ts';

const ORG_ID = 'org-alpha';
const OTHER_ORG_ID = 'org-victim';
const HOST_ID = 'host-local';

class StubPathRegistry extends SourcePathRegistryPort {
  override async listPaths() {
    return [];
  }

  override async assertAvailable() {
    return undefined;
  }
}

class StubPathOwner extends SourcePathOwnerPort {
  override async claim() {
    return undefined;
  }

  override async release() {
    return undefined;
  }

  override async releaseByOrg() {
    return undefined;
  }

  override async findOwner() {
    return null;
  }
}

class CustomRunDirLayout extends HostFsLayoutAdapter {
  constructor(
    home: string,
    private readonly customRunDir: string,
  ) {
    super({ harnesys: { home } } as AppConfig);
  }

  override runDir(): string {
    return this.customRunDir;
  }
}

function createSandboxRoot(): string {
  const base = existsSync('/tmp') ? '/tmp' : tmpdir();
  return mkdtempSync(join(base, 'harnesys-src-dest-'));
}

describe('SourceDestinationLocalAdapter', () => {
  let sandbox: string;
  let homeDir: string;
  let layout: HostFsLayoutAdapter;
  let adapter: SourceDestinationLocalAdapter;

  beforeEach(() => {
    sandbox = createSandboxRoot();
    homeDir = join(sandbox, 'harnesys-home');
    layout = new HostFsLayoutAdapter({ harnesys: { home: homeDir } } as AppConfig);
    layout.ensureHome();
    layout.ensureOrgDir(ORG_ID);
    layout.ensureOrgDir(OTHER_ORG_ID);
    layout.ensureOrgSourcesDir(ORG_ID);
    layout.ensureOrgSourcesDir(OTHER_ORG_ID);
    layout.ensureNodesDir();
    layout.ensureRunDir();
    writeFileSync(layout.identityDbPath(), 'sqlite');
    writeFileSync(join(homeDir, 'master.key'), 'secret');
    writeFileSync(layout.orgDbPath(OTHER_ORG_ID), 'victim-db');
    adapter = new SourceDestinationLocalAdapter(
      layout,
      new StubPathRegistry(),
      new StubPathOwner(),
    );
  });

  afterEach(() => {
    rmSync(sandbox, { recursive: true, force: true });
  });

  async function expectProtected(
    path: string,
    opts?: { mustExist?: boolean; allowWorkspaceTarget?: boolean },
  ) {
    await expect(
      adapter.validate({
        orgId: ORG_ID,
        hostId: HOST_ID,
        path,
        mustExist: opts?.mustExist,
        allowWorkspaceTarget: opts?.allowWorkspaceTarget,
      }),
    ).rejects.toBeInstanceOf(SourcePathProtectedException);
  }

  test('rejects sibling org directories and sibling org managed sources', async () => {
    const siblingSource = join(layout.orgSourcesDir(OTHER_ORG_ID), 'victim-repo');
    mkdirSync(siblingSource, { recursive: true });

    await expectProtected(layout.orgDir(OTHER_ORG_ID), { mustExist: true });
    await expectProtected(layout.orgDbPath(OTHER_ORG_ID));
    await expectProtected(join(layout.orgDir(OTHER_ORG_ID), 'threads'));
    await expectProtected(layout.orgDataDir(OTHER_ORG_ID), { mustExist: true });
    await expectProtected(layout.orgSourcesDir(OTHER_ORG_ID), { mustExist: true });
    await expectProtected(siblingSource, { mustExist: true });
  });

  test('rejects HARNESYS_HOME, ancestors, nodes, identity.db, master.key, and runDir', async () => {
    const ownOrgSub = join(layout.orgDir(ORG_ID), 'plugins');
    mkdirSync(ownOrgSub, { recursive: true });
    const runSub = join(layout.runDir(), 'ssh');
    mkdirSync(runSub, { recursive: true });

    await expectProtected(homeDir, { mustExist: true });
    await expectProtected(sandbox, { mustExist: true });
    await expectProtected(layout.nodesDir(), { mustExist: true });
    await expectProtected(join(layout.nodesDir(), `${OTHER_ORG_ID}.json`));
    await expectProtected(layout.identityDbPath());
    await expectProtected(join(homeDir, 'master.key'));
    await expectProtected(layout.orgDir(ORG_ID), { mustExist: true });
    await expectProtected(ownOrgSub, { mustExist: true });
    await expectProtected(layout.orgDataDir(ORG_ID), { mustExist: true });
    await expectProtected(layout.orgSourcesDir(ORG_ID), { mustExist: true });
    await expectProtected(layout.runDir(), { mustExist: true });
    await expectProtected(runSub, { mustExist: true });
  });

  test('rejects fallback runDir, its descendants, and its ancestors outside HARNESYS_HOME', async () => {
    const fallbackParent = join(sandbox, 'runtime-fallback');
    const fallbackRunDir = join(fallbackParent, 'run');
    const fallbackChild = join(fallbackRunDir, 'ssh');
    mkdirSync(fallbackChild, { recursive: true });

    const fallbackLayout = new CustomRunDirLayout(homeDir, fallbackRunDir);
    const fallbackAdapter = new SourceDestinationLocalAdapter(
      fallbackLayout,
      new StubPathRegistry(),
      new StubPathOwner(),
    );

    for (const target of [fallbackParent, fallbackRunDir, fallbackChild]) {
      await expect(
        fallbackAdapter.validate({
          orgId: ORG_ID,
          hostId: HOST_ID,
          path: target,
          mustExist: true,
        }),
      ).rejects.toBeInstanceOf(SourcePathProtectedException);
    }
  });

  test('rejects homedir, sensitive dotfiles/dirs, and system roots', async () => {
    const userHome = homedir();
    await expectProtected(userHome, { mustExist: true });
    await expectProtected(dirname(userHome), { mustExist: true });
    await expectProtected(join(userHome, '.ssh'));
    await expectProtected(join(userHome, '.ssh', 'id_ed25519'));
    await expectProtected(join(userHome, '.ssh', 'nested-dir'));
    await expectProtected(join(userHome, '.gnupg'));
    await expectProtected(join(userHome, '.aws', 'credentials'));
    await expectProtected(join(userHome, '.kube'));
    await expectProtected(join(userHome, '.docker'));

    await expectProtected('/etc', { mustExist: true });
    await expectProtected('/etc/ssh');
    await expectProtected('/var', { mustExist: true });
    await expectProtected('/var/log');
    await expectProtected('/usr', { mustExist: true });
    await expectProtected('/usr/bin');
    await expectProtected('/System');
    await expectProtected('/Library');
    await expectProtected('/root');
  });

  test('rejects symlinks targeting sibling org, ~/.ssh, or system roots', async () => {
    const linksDir = join(sandbox, 'links');
    mkdirSync(linksDir, { recursive: true });

    const linkToVictimOrg = join(linksDir, 'to-victim-org');
    symlinkSync(layout.orgDir(OTHER_ORG_ID), linkToVictimOrg);

    const linkToSsh = join(linksDir, 'to-ssh');
    symlinkSync(join(homedir(), '.ssh'), linkToSsh);

    const linkToEtc = join(linksDir, 'to-etc');
    symlinkSync('/etc', linkToEtc);

    const danglingToVictim = join(linksDir, 'dangling-victim');
    symlinkSync(join(layout.orgDir(OTHER_ORG_ID), 'missing-child'), danglingToVictim);

    const insideOwnSourcesLink = join(layout.orgSourcesDir(ORG_ID), 'escaped-clone');
    symlinkSync(layout.orgDir(OTHER_ORG_ID), insideOwnSourcesLink);

    const victimSub = join(layout.orgDir(OTHER_ORG_ID), 'sub');
    mkdirSync(victimSub, { recursive: true });

    await expectProtected(linkToVictimOrg, { mustExist: true });
    await expectProtected(join(linkToVictimOrg, 'sub'), { mustExist: true });
    await expectProtected(join(linkToVictimOrg, 'new-dir'));
    await expectProtected(linkToSsh);
    await expectProtected(join(linkToSsh, 'keys'));
    await expectProtected(linkToEtc, { mustExist: true });
    await expectProtected(join(linkToEtc, 'hosts'));
    await expectProtected(danglingToVictim);
    await expectProtected(insideOwnSourcesLink, { mustExist: true });
    await expectProtected(join(insideOwnSourcesLink, 'sub'), { mustExist: true });
  });

  test('rejects symlinks to non-protected targets and symlink loops as invalid', async () => {
    const projectDir = join(sandbox, 'projects', 'real-app');
    mkdirSync(projectDir, { recursive: true });

    const normalLink = join(sandbox, 'projects', 'app-link');
    symlinkSync(projectDir, normalLink);
    await expect(
      adapter.validate({ orgId: ORG_ID, hostId: HOST_ID, path: normalLink, mustExist: true }),
    ).rejects.toBeInstanceOf(SourcePathInvalidException);

    const loopA = join(sandbox, 'projects', 'loop-a');
    const loopB = join(sandbox, 'projects', 'loop-b');
    symlinkSync(loopB, loopA);
    symlinkSync(loopA, loopB);
    await expect(
      adapter.validate({ orgId: ORG_ID, hostId: HOST_ID, path: loopA }),
    ).rejects.toBeInstanceOf(SourcePathInvalidException);
  });

  test('allows own Workspace only when allowWorkspaceTarget is true and rejects nested children', async () => {
    const workspace = layout.ensureOrgWorkspaceSource(ORG_ID);
    const nestedWorkspace = join(workspace, 'nested');
    mkdirSync(nestedWorkspace, { recursive: true });

    await expectProtected(workspace, { mustExist: true, allowWorkspaceTarget: false });
    await expectProtected(workspace, { mustExist: true });
    await expectProtected(nestedWorkspace, { mustExist: true, allowWorkspaceTarget: true });
    await expectProtected(nestedWorkspace, { mustExist: true, allowWorkspaceTarget: false });

    const validated = await adapter.validate({
      orgId: ORG_ID,
      hostId: HOST_ID,
      path: workspace,
      mustExist: true,
      allowWorkspaceTarget: true,
    });
    expect(validated).toBe(realpathSync(workspace));
  });

  test('allows own orgSourcesDir managed clone targets and worktrees', async () => {
    const cloneTarget = join(layout.orgSourcesDir(ORG_ID), 'my-repo');
    const worktreeTarget = join(layout.orgSourcesDir(ORG_ID), 'my-repo.feature-1');

    const validatedClone = await adapter.validate({
      orgId: ORG_ID,
      hostId: HOST_ID,
      path: cloneTarget,
    });
    expect(validatedClone).toBe(join(realpathSync(layout.orgSourcesDir(ORG_ID)), 'my-repo'));

    const validatedWorktree = await adapter.validate({
      orgId: ORG_ID,
      hostId: HOST_ID,
      path: worktreeTarget,
    });
    expect(validatedWorktree).toBe(
      join(realpathSync(layout.orgSourcesDir(ORG_ID)), 'my-repo.feature-1'),
    );
  });

  test('allows own managed clone targets even when HARNESYS_HOME lives under tmpdir', async () => {
    const tmpSandbox = mkdtempSync(join(tmpdir(), 'harnesys-tmp-home-'));
    try {
      const tmpHome = join(tmpSandbox, 'home');
      const tmpLayout = new HostFsLayoutAdapter({ harnesys: { home: tmpHome } } as AppConfig);
      tmpLayout.ensureOrgSourcesDir(ORG_ID);
      tmpLayout.ensureOrgDir(OTHER_ORG_ID);
      const tmpAdapter = new SourceDestinationLocalAdapter(
        tmpLayout,
        new StubPathRegistry(),
        new StubPathOwner(),
      );

      const managedClone = join(tmpLayout.orgSourcesDir(ORG_ID), 'repo-a');
      const validated = await tmpAdapter.validate({
        orgId: ORG_ID,
        hostId: HOST_ID,
        path: managedClone,
      });
      expect(validated).toBe(join(realpathSync(tmpLayout.orgSourcesDir(ORG_ID)), 'repo-a'));

      await expect(
        tmpAdapter.validate({
          orgId: ORG_ID,
          hostId: HOST_ID,
          path: tmpLayout.orgDir(OTHER_ORG_ID),
          mustExist: true,
        }),
      ).rejects.toBeInstanceOf(SourcePathProtectedException);
    } finally {
      rmSync(tmpSandbox, { recursive: true, force: true });
    }
  });

  test('allows legitimate user project directories outside protected roots', async () => {
    const userProject = join(sandbox, 'projects', 'awesome-app');
    const prefixSibling = join(sandbox, 'harnesys-home-projects', 'app');
    mkdirSync(userProject, { recursive: true });
    mkdirSync(prefixSibling, { recursive: true });

    const validatedProject = await adapter.validate({
      orgId: ORG_ID,
      hostId: HOST_ID,
      path: userProject,
      mustExist: true,
    });
    expect(validatedProject).toBe(realpathSync(userProject));

    const validatedSibling = await adapter.validate({
      orgId: ORG_ID,
      hostId: HOST_ID,
      path: prefixSibling,
      mustExist: true,
    });
    expect(validatedSibling).toBe(realpathSync(prefixSibling));
  });
});

describe('assertSourcePathShape', () => {
  test('accepts Windows absolute paths with backslashes and forward slashes', () => {
    expect(() =>
      assertSourcePathShape('C:\\Users\\mikestotik\\Desktop\\Test Org', win32),
    ).not.toThrow();
    expect(() =>
      assertSourcePathShape('C:/Users/mikestotik/Desktop/Test Org', win32),
    ).not.toThrow();
    expect(() => assertSourcePathShape('\\\\server\\share\\Test Org', win32)).not.toThrow();
  });

  test('rejects Windows relative and drive-relative paths', () => {
    expect(() => assertSourcePathShape('Test Org', win32)).toThrow('must be absolute');
    expect(() => assertSourcePathShape('C:Test Org', win32)).toThrow('must be absolute');
  });

  test('rejects parent segments in both Windows separator styles', () => {
    expect(() => assertSourcePathShape('C:\\Users\\..\\secret', win32)).toThrow('parent segment');
    expect(() => assertSourcePathShape('C:/Users/../secret', win32)).toThrow('parent segment');
    expect(() => assertSourcePathShape('C:\\Users\\secret\0', win32)).toThrow('NUL byte');
  });

  test('keeps POSIX validation semantics', () => {
    expect(() => assertSourcePathShape('/home/user/Test Org', posix)).not.toThrow();
    expect(() => assertSourcePathShape('home/user/Test Org', posix)).toThrow('must be absolute');
    expect(() => assertSourcePathShape('/home/../secret', posix)).toThrow('parent segment');
  });
});

describe('sourcePathKey', () => {
  test('normalizes Windows separators and case', () => {
    expect(sourcePathKey('C:\\Users\\Mike\\Test Org')).toBe(
      sourcePathKey('c:/users/mike/test org'),
    );
    expect(
      isSameOrNestedPath(
        sourcePathKey('C:\\Users\\Mike\\Test Org\\nested'),
        sourcePathKey('c:/users/mike/test org'),
      ),
    ).toBe(true);
  });
});
