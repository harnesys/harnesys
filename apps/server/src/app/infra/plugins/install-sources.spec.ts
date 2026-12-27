import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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

  test('subdirectory escaping the repository is rejected and staging is cleaned up', async () => {
    const repo = writeGitRepo();
    const layout = tempLayout();
    await expect(
      stageInstallSource({ source: repo, subdirectory: '../outside' }, registries, layout, 'org-1'),
    ).rejects.toThrow(/path escapes repository root/);
    const stagingRoot = join(layout.pluginsDir('org-1'), '__staging');
    if (existsSync(stagingRoot)) {
      expect(await readdir(stagingRoot)).toEqual([]);
    }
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
      ),
    ).rejects.toThrow(/plugin directory not found/);
  });

  test('local path sources still stage the host directory directly', async () => {
    const dir = tempLocalDir();
    const layout = tempLayout();
    const staged = await stageInstallSource({ path: dir }, registries, layout, 'org-1');
    expect(staged.dir).toBe(dir);
    expect(staged.checkoutRoot).toBeUndefined();
  });
});

function tempLocalDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'plugin-local-'));
  dirs.push(dir);
  return dir;
}
