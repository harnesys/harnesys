import { describe, expect, test } from 'bun:test';
import {
  isTrustedMcpAppEvent,
  isTrustedMcpAppOrigin,
  MCP_APP_RPC_ERRORS,
  mcpAppHostContextNotification,
  mcpAppInitializeResult,
  mcpAppPostTargetOrigin,
  mcpAppRpcError,
  mcpAppRpcResult,
  mcpAppToolInputNotification,
  mcpAppToolResultNotification,
  parseMcpAppBridgeMessage,
  postMcpAppMessage,
} from './mcp-apps.bridge.ts';

describe('MCP Apps bridge message contract', () => {
  test('parses tool calls, initialize, context, chat, links and ping requests', () => {
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'approval_decide', arguments: { approvalId: 'a1', decision: 'approve' } },
      }),
    ).toEqual({
      kind: 'request',
      id: 1,
      method: 'tools/call',
      params: { name: 'approval_decide', arguments: { approvalId: 'a1', decision: 'approve' } },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 'init',
        method: 'ui/initialize',
        params: { protocolVersion: '2026-01-26', clientInfo: { name: 'view', version: '1' } },
      }),
    ).toEqual({
      kind: 'request',
      id: 'init',
      method: 'ui/initialize',
      params: {
        protocolVersion: '2026-01-26',
        clientInfo: { name: 'view', version: '1' },
      },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'ui/update-model-context',
        params: { structuredContent: { selected: 'a' } },
      }),
    ).toEqual({
      kind: 'request',
      id: 2,
      method: 'ui/update-model-context',
      params: { structuredContent: { selected: 'a' } },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 3,
        method: 'ui/message',
        params: { role: 'user', content: { type: 'text', text: 'hello' } },
      }),
    ).toEqual({
      kind: 'request',
      id: 3,
      method: 'ui/message',
      params: { role: 'user', text: 'hello' },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 4,
        method: 'ui/open-link',
        params: { url: 'https://example.com/docs' },
      }),
    ).toEqual({
      kind: 'request',
      id: 4,
      method: 'ui/open-link',
      params: { url: 'https://example.com/docs' },
    });
    expect(parseMcpAppBridgeMessage({ jsonrpc: '2.0', id: 5, method: 'ping' })).toEqual({
      kind: 'request',
      id: 5,
      method: 'ping',
      params: {},
    });
  });

  test('parses size, initialized, logging notifications and rejects unsafe payloads', () => {
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: 320.2, height: 480.1 },
      }),
    ).toEqual({
      kind: 'notification',
      method: 'ui/notifications/size-changed',
      params: { width: 321, height: 481 },
    });
    expect(
      parseMcpAppBridgeMessage({ jsonrpc: '2.0', method: 'ui/notifications/initialized' }),
    ).toEqual({ kind: 'notification', method: 'ui/notifications/initialized', params: undefined });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        method: 'notifications/message',
        params: { level: 'warning', data: 'slow' },
      }),
    ).toEqual({
      kind: 'notification',
      method: 'notifications/message',
      params: { level: 'warning', data: 'slow' },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: -1, height: 10 },
      }),
    ).toBeNull();
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: '', arguments: {} },
      }),
    ).toBeNull();
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'ui/open-link',
        params: { url: 'javascript:alert(1)' },
      }),
    ).toBeNull();
    expect(parseMcpAppBridgeMessage({ jsonrpc: '1.0', id: 1, method: 'ping' })).toBeNull();
    expect(parseMcpAppBridgeMessage({ jsonrpc: '2.0', id: 1, method: 'unknown' })).toBeNull();
    expect(parseMcpAppBridgeMessage({ jsonrpc: '2.0', id: 7, result: { ok: true } })).toEqual({
      kind: 'response',
      id: 7,
      ok: true,
      result: { ok: true },
    });
  });

  test('validates message origin and window identity strictly', () => {
    const frameWindow = {};
    expect(isTrustedMcpAppOrigin('null')).toBe(true);
    expect(isTrustedMcpAppOrigin('null', null)).toBe(true);
    expect(isTrustedMcpAppOrigin('https://evil.example', 'null')).toBe(false);
    expect(isTrustedMcpAppOrigin('null', '*')).toBe(false);
    expect(isTrustedMcpAppOrigin('https://app.example', 'https://app.example')).toBe(true);
    expect(isTrustedMcpAppEvent({ origin: 'null', source: frameWindow }, frameWindow)).toBe(true);
    expect(isTrustedMcpAppEvent({ origin: 'null', source: {} }, frameWindow)).toBe(false);
    expect(
      isTrustedMcpAppEvent({ origin: 'https://app.example', source: frameWindow }, frameWindow),
    ).toBe(false);
    expect(mcpAppPostTargetOrigin()).toBe('*');
    expect(mcpAppPostTargetOrigin(null)).toBe('*');
    expect(mcpAppPostTargetOrigin('https://app.example')).toBe('https://app.example');
    const sent: Array<{ message: unknown; target: string }> = [];
    expect(
      postMcpAppMessage(
        {
          postMessage: (message, targetOrigin) => {
            sent.push({ message, target: targetOrigin });
          },
        },
        { jsonrpc: '2.0', method: 'ping' },
      ),
    ).toBe(true);
    expect(sent).toEqual([{ message: { jsonrpc: '2.0', method: 'ping' }, target: '*' }]);
    expect(postMcpAppMessage(null, {})).toBe(false);
  });

  test('builds host context/theme/size notifications and RPC responses', () => {
    const init = mcpAppInitializeResult({
      theme: 'dark',
      locale: 'en-US',
      containerDimensions: { maxHeight: 640, maxWidth: 900 },
    });
    expect(init.protocolVersion).toBe('2026-01-26');
    expect(init.hostContext.theme).toBe('dark');
    expect(init.hostContext.locale).toBe('en-US');
    expect(init.hostContext.containerDimensions).toEqual({ maxHeight: 640, maxWidth: 900 });
    expect(mcpAppHostContextNotification({ theme: 'light' })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { theme: 'light' },
    });
    expect(mcpAppToolInputNotification({ q: 'x' })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-input',
      params: { arguments: { q: 'x' } },
    });
    expect(mcpAppToolResultNotification({ content: [] })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { content: [] },
    });
    expect(mcpAppRpcResult(1, { ok: true })).toEqual({
      jsonrpc: '2.0',
      id: 1,
      result: { ok: true },
    });
    expect(mcpAppRpcError(1, MCP_APP_RPC_ERRORS.forbidden, 'nope')).toEqual({
      jsonrpc: '2.0',
      id: 1,
      error: { code: -32000, message: 'nope' },
    });
  });
});
