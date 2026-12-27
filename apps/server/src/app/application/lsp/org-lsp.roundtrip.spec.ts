import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type OrgLspFile, withSourceLspOverride } from '../../domain/lsp/org-lsp-file.ts';
import { DeleteOrgLspServerUseCase } from './delete-org-lsp-server.use-case.ts';
import { GetOrgLspUseCase } from './get-org-lsp.use-case.ts';
import {
  createLayout,
  emptyPluginRegistry,
  emptyPluginRuntime,
  MissingToolchain,
  RecordingLsp,
} from './lsp.fakes.ts';
import { PutOrgLspUseCase } from './put-org-lsp.use-case.ts';
import { PutOrgLspRuntimeUseCase } from './put-org-lsp-runtime.use-case.ts';
import { UpsertOrgLspServerUseCase } from './upsert-org-lsp-server.use-case.ts';

describe('org LSP file roundtrip', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('PUT then GET preserves typescript server', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const lsp = new RecordingLsp();
    const put = new PutOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );
    const get = new GetOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );

    const putResult = await put.execute({
      orgId: 'org-1',
      body: {
        servers: {
          typescript: {
            command: 'typescript-language-server',
            args: ['--stdio'],
            extensionToLanguage: { '.ts': 'typescript' },
          },
        },
      },
    });

    expect(putResult.catalog?.length).toBeGreaterThan(0);
    expect(putResult.servers.some((server) => server.serverId === 'typescript')).toBe(true);
    expect(lsp.invalidatedOrgs).toEqual(['org-1']);

    const listed = await get.execute({ orgId: 'org-1' });
    expect(listed.servers).toHaveLength(1);
    expect(listed.servers[0]?.serverId).toBe('typescript');
    expect(listed.servers[0]?.command).toBe('typescript-language-server');
  });

  test('upsert writes the server entry and keeps existing ones', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const lsp = new RecordingLsp();
    const put = new PutOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );
    const upsert = new UpsertOrgLspServerUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );
    const get = new GetOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );

    await put.execute({
      orgId: 'org-1',
      body: {
        servers: {
          yaml: {
            command: 'yaml-language-server',
            args: ['--stdio'],
            extensionToLanguage: { '.yaml': 'yaml' },
          },
        },
      },
    });

    await upsert.execute({
      orgId: 'org-1',
      serverId: 'python',
      body: {
        command: 'pyright-langserver',
        args: ['--stdio'],
        extensionToLanguage: { '.py': 'python' },
      },
    });

    expect(lsp.invalidatedServers).toEqual([['org-1', 'python']]);

    const listed = await get.execute({ orgId: 'org-1' });
    const byId = new Map(listed.servers.map((server) => [server.serverId, server]));
    expect(byId.get('yaml')?.command).toBe('yaml-language-server');
    expect(byId.get('python')?.command).toBe('pyright-langserver');
    expect(byId.get('python')?.extensionToLanguage['.py']).toBe('python');
  });

  test('delete removes only its own entry', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const lsp = new RecordingLsp();
    const upsert = new UpsertOrgLspServerUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );
    const remove = new DeleteOrgLspServerUseCase(layout, lsp);
    const get = new GetOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );

    await upsert.execute({
      orgId: 'org-1',
      serverId: 'go',
      body: { command: 'gopls', extensionToLanguage: { '.go': 'go' } },
    });
    await remove.execute({ orgId: 'org-1', serverId: 'go' });
    expect(lsp.invalidatedServers).toEqual([
      ['org-1', 'go'],
      ['org-1', 'go'],
    ]);

    const listed = await get.execute({ orgId: 'org-1' });
    expect(listed.servers).toHaveLength(0);
  });

  test('upsert and delete reject plugin-owned ids', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const lsp = new RecordingLsp();
    const upsert = new UpsertOrgLspServerUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );
    const remove = new DeleteOrgLspServerUseCase(layout, lsp);

    expect(
      upsert.execute({
        orgId: 'org-1',
        serverId: 'plugin:anthropic:typescript',
        body: { command: 'typescript-language-server' },
      }),
    ).rejects.toThrow('belongs to a plugin');
    expect(
      remove.execute({ orgId: 'org-1', serverId: 'plugin:anthropic:typescript' }),
    ).rejects.toThrow('belongs to a plugin');
  });

  test('role defaults from catalog and runtime settings roundtrip', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const put = new PutOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new RecordingLsp(),
      new MissingToolchain(),
    );
    const get = new GetOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );
    const putRuntime = new PutOrgLspRuntimeUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );

    await put.execute({
      orgId: 'org-1',
      body: {
        servers: {
          stylelint: {
            command: 'stylelint-language-server',
            args: ['--stdio'],
            extensionToLanguage: { '.css': 'css' },
          },
          typescript: {
            command: 'typescript-language-server',
            args: ['--stdio'],
            extensionToLanguage: { '.ts': 'typescript' },
          },
        },
        runtime: { idleTimeoutMinutes: 5, maxSessions: 4 },
      },
    });

    const listed = await get.execute({ orgId: 'org-1' });
    const byId = new Map(listed.servers.map((server) => [server.serverId, server]));
    expect(byId.get('stylelint')?.role).toBe('lint');
    expect(byId.get('typescript')?.role).toBe('intelligence');
    expect(listed.runtime).toEqual({ idleTimeoutMinutes: 5, maxSessions: 4 });

    const updated = await putRuntime.execute({
      orgId: 'org-1',
      body: { idleTimeoutMinutes: 0, maxSessions: 32 },
    });
    expect(updated.runtime).toEqual({ idleTimeoutMinutes: 0, maxSessions: 32 });
    expect(updated.servers).toHaveLength(2);
    expect(updated.raw).toMatchObject({
      runtime: { idleTimeoutMinutes: 0, maxSessions: 32 },
      servers: { stylelint: { command: 'stylelint-language-server' } },
    });
  });

  test('invalid runtime settings report diagnostic and fall back to defaults', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const get = new GetOrgLspUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new MissingToolchain(),
    );

    layout.ensureOrgDir('org-1');
    writeFileSync(
      layout.lspConfigPath('org-1'),
      JSON.stringify({ servers: {}, runtime: { idleTimeoutMinutes: -1, maxSessions: 99 } }),
    );

    const listed = await get.execute({ orgId: 'org-1' });
    expect(listed.runtime).toEqual({ idleTimeoutMinutes: 10, maxSessions: 8 });
    expect(
      listed.diagnostics.some((diagnostic) => diagnostic.code === 'server_config_invalid'),
    ).toBe(true);
  });

  test('upsert keeps the raw config shape on write', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const upsert = new UpsertOrgLspServerUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      new RecordingLsp(),
      new MissingToolchain(),
    );
    const result = await upsert.execute({
      orgId: 'org-1',
      serverId: 'bad',
      body: { command: 'some-ls' },
    });
    expect(result.servers.some((server) => server.serverId === 'bad')).toBe(true);
    expect(result.raw).toMatchObject({
      bad: { command: 'some-ls', extensionToLanguage: {} },
    });
  });
});

describe('per-source LSP override', () => {
  test('adds source servers and replaces organization entries with the same id', () => {
    const orgFile: OrgLspFile = {
      raw: {},
      servers: [
        {
          serverId: 'typescript',
          command: 'typescript-language-server',
          extensionToLanguage: { '.ts': 'typescript' },
        },
        {
          serverId: 'python',
          command: 'pyright-langserver',
          extensionToLanguage: { '.py': 'python' },
        },
      ],
      runtime: { idleTimeoutMinutes: 10, maxSessions: 8 },
      diagnostics: [],
    };
    const merged = withSourceLspOverride(
      orgFile,
      JSON.stringify({
        servers: {
          typescript: {
            command: 'vtsls',
            extensionToLanguage: { '.ts': 'typescript' },
          },
          eslint: {
            command: 'vscode-eslint-language-server',
            role: 'lint',
            extensionToLanguage: { '.ts': 'typescript' },
          },
        },
      }),
      'sources/source-1/lsp_json',
    );
    expect(merged.servers.map((server) => server.serverId)).toEqual([
      'typescript',
      'eslint',
      'python',
    ]);
    expect(merged.servers.find((server) => server.serverId === 'typescript')?.command).toBe(
      'vtsls',
    );
  });
});
