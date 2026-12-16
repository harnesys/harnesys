import { describe, expect, test } from 'bun:test';
import type { LspServerSpec } from 'harnesys';
import type { LspServerSpec as FileLspSpec } from '../../domain/lsp/org-lsp-file.ts';
import type { PluginLspEntry } from '../../domain/plugin/plugin-runtime.port.ts';
import { extensionOwnerMap, extensionServersMap, resolveLspServers } from './server-resolution.ts';

type SpecRole = 'intelligence' | 'lint';

function fileSpec(serverId: string, exts: string[], role?: SpecRole): FileLspSpec {
  return {
    serverId,
    command: `cmd-${serverId}`,
    ...(role !== undefined ? { role } : {}),
    extensionToLanguage: Object.fromEntries(exts.map((e) => [e, 'x'])),
  };
}

function pluginSpec(serverId: string, exts: string[], role?: SpecRole): LspServerSpec {
  return {
    serverId,
    command: `cmd-${serverId}`,
    ...(role !== undefined ? { role } : {}),
    extensionToLanguage: Object.fromEntries(exts.map((e) => [e, 'x'])),
  };
}

function pluginEntry(
  serverId: string,
  exts: string[],
  disabled = false,
  role?: SpecRole,
): PluginLspEntry {
  return {
    serverId: `plugin:p1:${serverId}`,
    plugin: 'p1',
    spec: pluginSpec(serverId, exts, role),
    disabled,
  };
}

describe('resolveLspServers', () => {
  test('file server shadows plugin server on shared extension', () => {
    const resolved = resolveLspServers(
      [fileSpec('file-ts', ['.ts'])],
      [pluginEntry('ts', ['.ts', '.tsx'])],
      new Set(),
    );
    const file = resolved.find((entry) => entry.origin === 'file');
    const plugin = resolved.find((entry) => entry.origin === 'plugin');
    expect(file?.shadowed).toBe(false);
    expect(plugin?.shadowed).toBe(true);
  });

  test('disabled plugin servers are excluded', () => {
    const resolved = resolveLspServers(
      [],
      [pluginEntry('ts', ['.ts'], true)],
      new Set(['plugin:p1:ts']),
    );
    expect(resolved).toEqual([]);
  });

  test('extension map routes to the winning server', () => {
    const resolved = resolveLspServers(
      [fileSpec('file-ts', ['.ts'])],
      [pluginEntry('py', ['.py'])],
      new Set(),
    );
    const map = extensionOwnerMap(resolved);
    expect(map.get('.ts')?.serverId).toBe('file:file-ts');
    expect(map.get('.py')?.serverId).toBe('plugin:p1:py');
  });

  test('no server for an extension yields empty owner', () => {
    const resolved = resolveLspServers([], [pluginEntry('py', ['.py'])], new Set());
    expect(extensionOwnerMap(resolved).get('.ts')).toBeUndefined();
  });

  test('lint server and intelligence server coexist for the same extension', () => {
    const resolved = resolveLspServers(
      [fileSpec('ts', ['.ts'])],
      [pluginEntry('biome', ['.ts', '.js'], false, 'lint')],
      new Set(),
    );
    const intelligence = resolved.find((entry) => entry.origin === 'file');
    const lint = resolved.find((entry) => entry.origin === 'plugin');
    expect(intelligence?.shadowed).toBe(false);
    expect(lint?.shadowed).toBe(false);

    const owners = extensionOwnerMap(resolved);
    expect(owners.get('.ts')?.serverId).toBe('file:ts');
    expect(owners.get('.js')).toBeUndefined();

    const servers = extensionServersMap(resolved);
    expect(servers.get('.ts')?.map((entry) => entry.serverId)).toEqual([
      'file:ts',
      'plugin:p1:biome',
    ]);
    expect(servers.get('.js')?.map((entry) => entry.serverId)).toEqual(['plugin:p1:biome']);
  });

  test('multiple lint servers coexist and each is listed once per extension', () => {
    const resolved = resolveLspServers(
      [fileSpec('ts', ['.ts'])],
      [pluginEntry('biome', ['.ts'], false, 'lint'), pluginEntry('oxlint', ['.ts'], false, 'lint')],
      new Set(),
    );
    const ids = extensionServersMap(resolved)
      .get('.ts')
      ?.map((entry) => entry.serverId);
    expect(ids).toEqual(['file:ts', 'plugin:p1:biome', 'plugin:p1:oxlint']);
    expect(extensionOwnerMap(resolved).get('.ts')?.serverId).toBe('file:ts');
  });
});
