import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PluginRegistryPort } from '../../domain/plugin/plugin-registry.port.ts';
import { PluginRuntimePort } from '../../domain/plugin/plugin-runtime.port.ts';
import { GetOrgLspUseCase } from './get-org-lsp.use-case.ts';
import {
  createLayout,
  emptyPluginRegistry,
  emptyPluginRuntime,
  MissingToolchain,
  RecordingLsp,
} from './lsp.fakes.ts';
import { RestartOrgLspServerUseCase } from './restart-org-lsp-server.use-case.ts';
import { SetOrgLspServerStateUseCase } from './set-org-lsp-server-state.use-case.ts';
import { UpsertOrgLspServerUseCase } from './upsert-org-lsp-server.use-case.ts';

describe('org LSP plugin servers and mutations', () => {
  const dirs: string[] = [];

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('upsert preserves omitted optional fields and unknown raw fields', async () => {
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
    layout.ensureOrgDir('org-1');
    writeFileSync(
      layout.lspConfigPath('org-1'),
      JSON.stringify({
        servers: {
          stylelint: {
            command: 'stylelint-language-server',
            args: ['--stdio'],
            role: 'intelligence',
            extensionToLanguage: { '.css': 'css' },
            env: { FOO: 'bar' },
            settings: { configFile: '.stylelintrc' },
            initializationOptions: { verbose: true },
          },
        },
      }),
    );

    const result = await upsert.execute({
      orgId: 'org-1',
      serverId: 'stylelint',
      body: { command: 'stylelint-language-server' },
    });
    expect(result.raw).toMatchObject({
      servers: {
        stylelint: {
          command: 'stylelint-language-server',
          args: ['--stdio'],
          role: 'intelligence',
          extensionToLanguage: { '.css': 'css' },
          env: { FOO: 'bar' },
          settings: { configFile: '.stylelintrc' },
          initializationOptions: { verbose: true },
        },
      },
    });
    const entry = result.servers.find((server) => server.serverId === 'stylelint');
    expect(entry?.role).toBe('intelligence');
    expect(entry?.extensionToLanguage['.css']).toBe('css');
  });

  test('plugin servers use qualified ids and disabled entries do not claim extensions', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const lspServers = [
      {
        serverId: 'plugin:p1:disabled-ts',
        plugin: 'p1',
        spec: {
          serverId: 'disabled-ts',
          command: 'disabled-ls',
          role: 'intelligence' as const,
          extensionToLanguage: { '.ts': 'typescript', '.js': 'javascript' },
        },
        disabled: true,
      },
      {
        serverId: 'plugin:p1:ts',
        plugin: 'p1',
        spec: {
          serverId: 'ts',
          command: 'typescript-language-server',
          role: 'intelligence' as const,
          extensionToLanguage: { '.ts': 'typescript' },
        },
        disabled: false,
      },
    ];
    const runtime = Object.assign(Object.create(PluginRuntimePort.prototype), {
      bundle: async () => ({
        entries: [],
        skills: {},
        mcpJson: {},
        agents: [],
        lspServers,
      }),
      invalidate: () => undefined,
    }) as PluginRuntimePort;
    const plugins = Object.assign(Object.create(PluginRegistryPort.prototype), {
      approvals: () => ['disabled-ts', 'ts'],
      listDisabledServers: () => [],
      setServerDisabled: () => undefined,
    }) as PluginRegistryPort;
    const get = new GetOrgLspUseCase(layout, runtime, plugins, new MissingToolchain());

    const listed = await get.execute({ orgId: 'org-1' });
    const byId = new Map(listed.servers.map((server) => [server.serverId, server]));
    const disabledEntry = byId.get('plugin:p1:disabled-ts');
    const enabledEntry = byId.get('plugin:p1:ts');
    expect(disabledEntry?.disabled).toBe(true);
    expect(disabledEntry?.granted).toBe(true);
    expect(disabledEntry?.extensionToLanguage).toEqual({
      '.ts': 'typescript',
      '.js': 'javascript',
    });
    expect(enabledEntry?.disabled).toBe(false);
    expect(enabledEntry?.granted).toBe(true);
    expect(enabledEntry?.extensionToLanguage).toEqual({ '.ts': 'typescript' });
  });

  test('plugin server state toggles raw plugin id and invalidates runtime and server', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    const disabledPlugins: { pluginName: string; serverId: string }[] = [];
    const calls: [string, string, string, boolean][] = [];
    const runtimeInvalidated: string[] = [];
    const lspServers = [
      {
        serverId: 'plugin:p1:ts',
        plugin: 'p1',
        spec: {
          serverId: 'ts',
          command: 'typescript-language-server',
          role: 'intelligence' as const,
          extensionToLanguage: { '.ts': 'typescript' },
        },
        disabled: false,
      },
    ];
    const runtime = Object.assign(Object.create(PluginRuntimePort.prototype), {
      bundle: async () => ({
        entries: [],
        skills: {},
        mcpJson: {},
        agents: [],
        lspServers,
      }),
      invalidate: (orgId: string) => {
        runtimeInvalidated.push(orgId);
      },
    }) as PluginRuntimePort;
    const plugins = Object.assign(Object.create(PluginRegistryPort.prototype), {
      approvals: () => ['ts'],
      listDisabledServers: () => disabledPlugins,
      setServerDisabled: async (
        name: string,
        serverId: string,
        orgId: string,
        disabled: boolean,
      ) => {
        calls.push([name, serverId, orgId, disabled]);
        if (disabled) {
          disabledPlugins.push({ pluginName: name, serverId });
        } else {
          disabledPlugins.splice(
            0,
            disabledPlugins.length,
            ...disabledPlugins.filter(
              (entry) => !(entry.pluginName === name && entry.serverId === serverId),
            ),
          );
        }
      },
    }) as PluginRegistryPort;
    const lsp = new RecordingLsp();
    const setState = new SetOrgLspServerStateUseCase(
      layout,
      runtime,
      plugins,
      lsp,
      new MissingToolchain(),
    );

    const stopped = await setState.execute({
      orgId: 'org-1',
      serverId: 'plugin:p1:ts',
      disabled: true,
    });
    expect(calls).toEqual([['p1', 'ts', 'org-1', true]]);
    expect(runtimeInvalidated).toEqual(['org-1']);
    expect(lsp.invalidatedServers).toEqual([['org-1', 'plugin:p1:ts']]);
    expect(stopped.servers.find((server) => server.serverId === 'plugin:p1:ts')?.disabled).toBe(
      true,
    );

    const enabled = await setState.execute({
      orgId: 'org-1',
      serverId: 'plugin:p1:ts',
      disabled: false,
    });
    expect(calls[1]).toEqual(['p1', 'ts', 'org-1', false]);
    expect(enabled.servers.find((server) => server.serverId === 'plugin:p1:ts')?.disabled).toBe(
      false,
    );
  });

  test('restarting a disabled file server is allowed', async () => {
    const home = mkdtempSync(join(tmpdir(), 'harnesys-lsp-'));
    dirs.push(home);
    const layout = createLayout(home);
    layout.ensureOrgDir('org-1');
    writeFileSync(
      layout.lspConfigPath('org-1'),
      JSON.stringify({
        servers: {
          typescript: {
            command: 'typescript-language-server',
            extensionToLanguage: { '.ts': 'typescript' },
            disabled: true,
          },
        },
      }),
    );
    const lsp = new RecordingLsp();
    const restart = new RestartOrgLspServerUseCase(
      layout,
      emptyPluginRuntime,
      emptyPluginRegistry,
      lsp,
      new MissingToolchain(),
    );

    const result = await restart.execute({ orgId: 'org-1', serverId: 'typescript' });
    expect(lsp.invalidatedServers).toEqual([['org-1', 'typescript']]);
    expect(result.servers.find((server) => server.serverId === 'typescript')?.disabled).toBe(true);
  });
});
