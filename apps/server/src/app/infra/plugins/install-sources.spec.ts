import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, symlinkSync, writeFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException } from '@harnesys/brix';
import { PluginValidationException } from '../../domain/plugin/plugin.error.ts';
import { PluginRegistriesPort } from '../../domain/plugin/plugin-registries.port.ts';
import { FakeLayout } from '../addons/catalog/fake-layout.ts';
import { stageInstallSource, synthesizePluginManifest } from './install-sources.ts';

const dirs: string[] = [];
async function tempDir(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'lsp-install-'));
  dirs.push(dir);
  return dir;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((dir) => rm(dir, { recursive: true, force: true })));
});

describe('synthesizePluginManifest', () => {
  test('writes .claude-plugin/plugin.json with inline components', async () => {
    const dir = await tempDir();
    await synthesizePluginManifest(dir, {
      name: 'typescript-lsp',
      version: '1.0.0',
      description: 'TS language server',
      lspServers: { typescript: { command: 'typescript-language-server', args: ['--stdio'] } },
    });
    const manifest = JSON.parse(
      await readFile(join(dir, '.claude-plugin', 'plugin.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(manifest.name).toBe('typescript-lsp');
    expect(manifest.version).toBe('1.0.0');
    expect(manifest.lspServers).toBeDefined();
    expect('homepage' in manifest).toBe(false);
  });

  test('re-running overwrites the previous manifest', async () => {
    const dir = await tempDir();
    await synthesizePluginManifest(dir, { name: 'a' });
    await synthesizePluginManifest(dir, { name: 'b' });
    const manifest = JSON.parse(
      await readFile(join(dir, '.claude-plugin', 'plugin.json'), 'utf8'),
    ) as Record<string, unknown>;
    expect(manifest.name).toBe('b');
  });
});

const registries = Object.create(PluginRegistriesPort.prototype) as PluginRegistriesPort;

function git(args: string[], cwd: string): void {
  const result = Bun.spawnSync(['git', ...args], { cwd });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(' ')} failed: ${result.stderr.toString()}`);
  }
}

function writeGitRepo(): string {
  const repo = mkdtempSync(join(tmpdir(), 'plugin-git-'));
  dirs.push(repo);
  mkdirSync(join(repo, 'plugins', 'demo', '.claude-plugin'), { recursive: true });
  writeFileSync(
    join(repo, 'plugins', 'demo', '.claude-plugin', 'plugin.json'),
    JSON.stringify({ name: 'demo', version: '1.0.0' }),
    'utf8',
  );
  git(['init'], repo);
  git(['config', 'user.email', 'test@example.com'], repo);
  git(['config', 'user.name', 'Test User'], repo);
  git(['add', '.'], repo);
  git(['commit', '-m', 'init'], repo);
  return repo;
}

function tempLayout(): FakeLayout {
  const layout = new FakeLayout();
  dirs.push(layout.root);
  return layout;
}

describe('stageInstallSource', () => {
  test('git source with a subdirectory stages the directory inside the repository', async () => {
    const repo = writeGitRepo();
    const layout = tempLayout();
    const staged = await stageInstallSource(
      { source: repo, subdirectory: 'plugins/demo' },
      registries,
      layout,
      'org-1',
      { allowLocalGit: true },
    );
    try {
      expect(staged.checkoutRoot).toBeDefined();
      expect(staged.dir).toBe(join(staged.checkoutRoot ?? '', 'plugins', 'demo'));
      expect(existsSync(join(staged.dir, '.claude-plugin', 'plugin.json'))).toBe(true);
    } finally {
      await staged.cleanup?.();
    }
    expect(existsSync(staged.checkoutRoot ?? '')).toBe(false);
  });

  test('git source rejects local filesystem paths by default', async () => {
    const repo = writeGitRepo();
    const layout = tempLayout();
    await expect(
      stageInstallSource(
        { source: repo, subdirectory: 'plugins/demo' },
        registries,
        layout,
        'org-1',
      ),
    ).rejects.toBeInstanceOf(PluginValidationException);
  });

  test('subdirectory escaping the repository is rejected and staging is cleaned up', async () => {
    const repo = writeGitRepo();
    const layout = tempLayout();
    await expect(
      stageInstallSource(
        { source: repo, subdirectory: '../outside' },
        registries,
        layout,
        'org-1',
        { allowLocalGit: true },
      ),
    ).rejects.toThrow(/path escapes repository root/);
    const stagingRoot = join(layout.pluginsDir('org-1'), '__staging');
    if (existsSync(stagingRoot)) {
      expect(await readdir(stagingRoot)).toEqual([]);
    }
  });

  test('symlinked subdirectory escaping the repository root is rejected', async () => {
    const outside = tempLocalDir();
    const repo = writeGitRepo();
    symlinkSync(outside, join(repo, 'plugins', 'escape-link'));
    git(['add', '.'], repo);
    git(['commit', '-m', 'add escape symlink'], repo);
    const layout = tempLayout();
    await expect(
      stageInstallSource(
        { source: repo, subdirectory: 'plugins/escape-link' },
        registries,
        layout,
        'org-1',
        { allowLocalGit: true },
      ),
    ).rejects.toThrow(/path escapes repository root/);
  });

  test('missing subdirectory is rejected', async () => {
    const repo = writeGitRepo();
    const layout = tempLayout();
    await expect(
      stageInstallSource(
        { source: repo, subdirectory: 'plugins/missing' },
        registries,
        layout,
        'org-1',
        { allowLocalGit: true },
      ),
    ).rejects.toThrow(/plugin directory not found/);
  });

  test('local path sources require host-admin allowLocalPath permission', async () => {
    const dir = tempLocalDir();
    const layout = tempLayout();
    await expect(
      stageInstallSource({ path: dir }, registries, layout, 'org-1'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  test('local path sources stage when allowLocalPath is granted', async () => {
    const dir = tempLocalDir();
    const layout = tempLayout();
    const staged = await stageInstallSource({ path: dir }, registries, layout, 'org-1', {
      allowLocalPath: true,
    });
    expect(staged.dir).toBe(dir);
    expect(staged.checkoutRoot).toBeUndefined();
  });

  test('local path staging rejects relative and absolute symlinks escaping root', async () => {
    const outside = tempLocalDir();
    writeFileSync(join(outside, 'secret.txt'), 'secret', 'utf8');

    const dirRel = tempLocalDir();
    symlinkSync(
      join('..', outside.split('/').at(-1) ?? '', 'secret.txt'),
      join(dirRel, 'leak.txt'),
    );
    const layout = tempLayout();
    await expect(
      stageInstallSource({ path: dirRel }, registries, layout, 'org-1', { allowLocalPath: true }),
    ).rejects.toThrow(/symlink escaping root/);

    const dirAbs = tempLocalDir();
    symlinkSync(join(outside, 'secret.txt'), join(dirAbs, 'abs-leak.txt'));
    await expect(
      stageInstallSource({ path: dirAbs }, registries, layout, 'org-1', { allowLocalPath: true }),
    ).rejects.toThrow(/absolute symlink escaping root/);

    const dirDangling = tempLocalDir();
    symlinkSync('../../outside-dangling', join(dirDangling, 'dangling.txt'));
    await expect(
      stageInstallSource({ path: dirDangling }, registries, layout, 'org-1', {
        allowLocalPath: true,
      }),
    ).rejects.toThrow(/symlink escaping root/);
  });

  test('local path staging permits relative symlinks staying within root', async () => {
    const dir = tempLocalDir();
    writeFileSync(join(dir, 'README.md'), 'hello', 'utf8');
    mkdirSync(join(dir, 'docs'), { recursive: true });
    symlinkSync('../README.md', join(dir, 'docs', 'README.md'));
    const layout = tempLayout();
    const staged = await stageInstallSource({ path: dir }, registries, layout, 'org-1', {
      allowLocalPath: true,
    });
    expect(staged.dir).toBe(dir);
  });

  test('catalog git source rejects non-https URLs and local paths', async () => {
    const layout = tempLayout();
    for (const badUrl of [
      'file:///etc/passwd',
      'ext::sh -c id',
      'http://example.com/repo.git',
      'ssh://git@github.com/org/repo.git',
      '../../local-repo',
    ]) {
      const mockRegistries = Object.assign(
        Object.create(PluginRegistriesPort.prototype) as PluginRegistriesPort,
        {
          findCatalogEntry: async () => ({
            registryId: 'reg-1',
            pluginName: 'evil',
            installable: true,
            installSource: { type: 'url' as const, url: badUrl },
          }),
          findById: async () => ({
            id: 'reg-1',
            name: 'reg-1',
            kind: 'claude-marketplace' as const,
            source: 'https://example.com/marketplace.json',
            path: join(layout.marketplacesDir(), 'reg-1'),
            createdAt: '',
            updatedAt: '',
          }),
        },
      );
      await expect(
        stageInstallSource(
          { registryId: 'reg-1', pluginName: 'evil' },
          mockRegistries,
          layout,
          'org-1',
        ),
      ).rejects.toBeInstanceOf(PluginValidationException);
    }
  });
});

function tempLocalDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-local-'));
  dirs.push(dir);
  return dir;
}
