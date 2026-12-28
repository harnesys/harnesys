import { describe, expect, test } from 'bun:test';
import type { ComponentStatus, HookSpec, McpServerSpec, PluginComponent, PluginIr } from 'harnesys';
import { applyGrantGating, componentGrantClass } from './plugin-grant-gate.ts';

function irOf(components: PluginComponent[]): PluginIr {
  return {
    identity: { name: 'demo' },
    sourceFormat: 'claude-compat',
    components,
    grants: { needsProcess: true, needsNetwork: true },
    diagnostics: [],
  };
}

function mcpComponent(spec: McpServerSpec, status: ComponentStatus = 'native'): PluginComponent {
  return {
    kind: 'mcp-server',
    spec,
    source: { file: 'plugin.json', pointer: `/mcpServers/${spec.serverId}` },
    status,
  };
}

function mcpToolHookComponent(server: string): PluginComponent {
  const spec: HookSpec = {
    binding: {
      id: 'hook-1',
      origin: 'plugin',
      event: 'PreToolUse',
      handler: { type: 'mcp_tool', server, tool: 'inspect' },
      vars: { pluginRoot: '/tmp/plugin', pluginData: '/tmp/data' },
    },
  };
  return {
    kind: 'hook',
    spec,
    source: { file: 'hooks/hooks.json', pointer: '/hooks/PreToolUse/0' },
    status: 'native',
  };
}

describe('applyGrantGating', () => {
  test('stdio server without process grant is blocked_by_grant', () => {
    const gated = applyGrantGating(
      irOf([
        mcpComponent({ serverId: 'fs', config: { type: 'stdio', command: 'uvx', args: ['fs'] } }),
      ]),
      {},
      new Set(['fs']),
    );
    expect(gated.components[0]?.status).toBe('blocked_by_grant');
  });

  test('unapproved stdio server is blocked with needs_server_approval', () => {
    const gated = applyGrantGating(
      irOf([mcpComponent({ serverId: 'fs', config: { type: 'stdio', command: 'uvx' } })]),
      { process: true },
      new Set(),
    );
    expect(gated.components[0]?.status).toBe('blocked_by_grant');
    expect(gated.components[0]?.inertReason).toBe('needs_server_approval');
  });

  test('approved stdio server with process grant stays native', () => {
    const gated = applyGrantGating(
      irOf([mcpComponent({ serverId: 'fs', config: { type: 'stdio', command: 'uvx' } })]),
      { process: true },
      new Set(['fs']),
    );
    expect(gated.components[0]?.status).toBe('native');
  });

  test('url server needs network grant, not approval', () => {
    const gated = applyGrantGating(
      irOf([
        mcpComponent({
          serverId: 'web',
          config: { type: 'streamable-http', url: 'https://mcp.example.com' },
        }),
      ]),
      { network: true },
      new Set(),
    );
    expect(gated.components[0]?.status).toBe('native');
  });

  test('mcp_tool hook targeting undeclared or external MCP server fails closed to process grant', () => {
    const hook = mcpToolHookComponent('external-org-mcp');
    const ir = irOf([hook]);
    expect(componentGrantClass(hook, ir)).toBe('process');

    const deniedNoGrants = applyGrantGating(ir, {}, new Set());
    expect(deniedNoGrants.components[0]?.status).toBe('blocked_by_grant');

    const deniedNetworkOnly = applyGrantGating(ir, { content: true, network: true }, new Set());
    expect(deniedNetworkOnly.components[0]?.status).toBe('blocked_by_grant');

    const allowedWithProcess = applyGrantGating(ir, { process: true }, new Set());
    expect(allowedWithProcess.components[0]?.status).toBe('native');
  });

  test('mcp_tool hook targeting another plugin prefix fails closed even if local server shares suffix', () => {
    const localHttpServer = mcpComponent({
      serverId: 'web',
      config: { type: 'streamable-http', url: 'https://mcp.example.com' },
    });
    const externalHook = mcpToolHookComponent('plugin:other-plugin:web');
    const ir = irOf([localHttpServer, externalHook]);

    expect(componentGrantClass(externalHook, ir)).toBe('process');
    const gated = applyGrantGating(ir, { network: true }, new Set());
    expect(gated.components[0]?.status).toBe('native');
    expect(gated.components[1]?.status).toBe('blocked_by_grant');
  });

  test('mcp_tool hook targeting same-plugin HTTP server inherits network grant class', () => {
    const localHttpServer = mcpComponent({
      serverId: 'web',
      config: { type: 'streamable-http', url: 'https://mcp.example.com' },
    });
    const directHook = mcpToolHookComponent('web');
    const prefixedHook = mcpToolHookComponent('plugin:demo:web');
    const ir = irOf([localHttpServer, directHook, prefixedHook]);

    expect(componentGrantClass(directHook, ir)).toBe('network');
    expect(componentGrantClass(prefixedHook, ir)).toBe('network');

    const denied = applyGrantGating(ir, {}, new Set());
    expect(denied.components[1]?.status).toBe('blocked_by_grant');
    expect(denied.components[2]?.status).toBe('blocked_by_grant');

    const allowed = applyGrantGating(ir, { network: true }, new Set());
    expect(allowed.components[1]?.status).toBe('native');
    expect(allowed.components[2]?.status).toBe('native');
  });

  test('mcp_tool hook targeting non-native server fails closed to process grant', () => {
    const inertHttpServer = mcpComponent(
      {
        serverId: 'web',
        config: { type: 'streamable-http', url: 'https://mcp.example.com' },
      },
      'inert',
    );
    const hook = mcpToolHookComponent('web');
    const ir = irOf([inertHttpServer, hook]);

    expect(componentGrantClass(hook, ir)).toBe('process');
    expect(applyGrantGating(ir, { network: true }, new Set()).components[1]?.status).toBe(
      'blocked_by_grant',
    );
  });
});
