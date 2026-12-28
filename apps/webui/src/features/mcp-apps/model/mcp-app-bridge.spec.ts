import { describe, expect, test } from 'bun:test';
import {
  isSafeExternalUrl,
  isTrustedMcpAppEvent,
  isTrustedMcpAppOrigin,
  mcpAppHostContextNotification,
  mcpAppInitializeResult,
  mcpAppPostTargetOrigin,
  mcpAppRpcError,
  mcpAppRpcResult,
  mcpAppToolInputNotification,
  mcpAppToolResultNotification,
  parseMcpAppBridgeMessage,
} from './mcp-app-bridge.ts';
import { buildMcpAppHostCsp, injectHostCspIntoHtml, isSafeCspDomain } from './mcp-app-csp.ts';

const HTML = '<!DOCTYPE html><html><head><title>x</title></head><body></body></html>';

describe('McpAppFrame CSP injection', () => {
  test('builds a locked-down policy and admits only validated declared domains', () => {
    expect(isSafeCspDomain('https://cdn.example.com')).toBe(true);
    expect(isSafeCspDomain('https://evil.com; script-src *')).toBe(false);
    const csp = buildMcpAppHostCsp({
      resourceDomains: ['https://cdn.example.com', 'https://bad.com;x'],
      connectDomains: ['https://api.example.com'],
    });
    expect(csp).toContain("default-src 'none'");
    expect(csp).toContain("script-src 'unsafe-inline' https://cdn.example.com");
    expect(csp).toContain('connect-src https://api.example.com');
    expect(csp).not.toContain('bad.com');
    expect(csp).toContain("frame-src 'none'");
    expect(csp).toContain("base-uri 'none'");
    expect(csp).toContain("form-action 'none'");
  });

  test('injects the CSP meta tag into head or document fallback positions', () => {
    const withHead = injectHostCspIntoHtml(HTML, { connectDomains: ['https://api.example.com'] });
    expect(withHead.indexOf('Content-Security-Policy')).toBeGreaterThan(withHead.indexOf('<head>'));
    expect(withHead.indexOf('Content-Security-Policy')).toBeLessThan(withHead.indexOf('<title>'));
    expect(withHead).toContain('connect-src https://api.example.com');
    const bare = injectHostCspIntoHtml('<html><body>hi</body></html>');
    expect(bare).toContain('<html><head><meta http-equiv="Content-Security-Policy"');
    const fragment = injectHostCspIntoHtml('<div>hi</div>');
    expect(fragment.startsWith('<meta http-equiv="Content-Security-Policy"')).toBe(true);
  });
});

describe('McpAppFrame bridge helpers', () => {
  test('parses view requests and notifications and rejects unsafe ones', () => {
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'refresh', arguments: { id: 'x' } },
      }),
    ).toEqual({
      kind: 'request',
      id: 1,
      method: 'tools/call',
      params: { name: 'refresh', arguments: { id: 'x' } },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: 200, height: 150 },
      }),
    ).toEqual({
      kind: 'notification',
      method: 'ui/notifications/size-changed',
      params: { width: 200, height: 150 },
    });
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        id: 2,
        method: 'ui/open-link',
        params: { url: 'javascript:alert(1)' },
      }),
    ).toBeNull();
    expect(
      parseMcpAppBridgeMessage({
        jsonrpc: '2.0',
        method: 'ui/notifications/size-changed',
        params: { width: -5, height: 10 },
      }),
    ).toBeNull();
    expect(isSafeExternalUrl('https://example.com/x')).toBe(true);
    expect(isSafeExternalUrl('http://user:pass@example.com')).toBe(false);
    expect(isSafeExternalUrl('data:text/html,hi')).toBe(false);
    expect(parseMcpAppBridgeMessage({ jsonrpc: '2.0', method: 'ui/unknown' })).toBeNull();
  });

  test('checks origin and window identity; wildcard origins are never trusted', () => {
    const frameWindow = {};
    expect(isTrustedMcpAppOrigin('null')).toBe(true);
    expect(isTrustedMcpAppOrigin('https://app.example', 'https://app.example')).toBe(true);
    expect(isTrustedMcpAppOrigin('https://app.example')).toBe(false);
    expect(isTrustedMcpAppOrigin('null', '*')).toBe(false);
    expect(isTrustedMcpAppEvent({ origin: 'null', source: frameWindow }, frameWindow)).toBe(true);
    expect(isTrustedMcpAppEvent({ origin: 'null', source: {} }, frameWindow)).toBe(false);
    expect(
      isTrustedMcpAppEvent({ origin: 'https://app.example', source: frameWindow }, frameWindow),
    ).toBe(false);
    expect(mcpAppPostTargetOrigin()).toBe('*');
    expect(mcpAppPostTargetOrigin('https://app.example')).toBe('https://app.example');
  });

  test('builds host initialize result and context/tool notifications', () => {
    const init = mcpAppInitializeResult({
      theme: 'light',
      locale: 'en',
      containerDimensions: { maxHeight: 600, maxWidth: 1200 },
    });
    expect(init.protocolVersion).toBe('2026-01-26');
    expect(init.hostContext.theme).toBe('light');
    expect(init.hostContext.containerDimensions).toEqual({ maxHeight: 600, maxWidth: 1200 });
    expect(mcpAppHostContextNotification({ theme: 'dark' })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/host-context-changed',
      params: { theme: 'dark' },
    });
    expect(mcpAppToolInputNotification({ a: 1 })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-input',
      params: { arguments: { a: 1 } },
    });
    expect(mcpAppToolResultNotification({ content: [] })).toEqual({
      jsonrpc: '2.0',
      method: 'ui/notifications/tool-result',
      params: { content: [] },
    });
    expect(mcpAppRpcResult(3, { ok: true })).toEqual({
      jsonrpc: '2.0',
      id: 3,
      result: { ok: true },
    });
    expect(mcpAppRpcError(3, -32601, 'missing')).toEqual({
      jsonrpc: '2.0',
      id: 3,
      error: { code: -32601, message: 'missing' },
    });
  });
});
