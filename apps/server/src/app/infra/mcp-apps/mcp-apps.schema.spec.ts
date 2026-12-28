import { describe, expect, test } from 'bun:test';
import {
  clientSupportsMcpApps,
  mcpAppsClientCapability,
  mcpAppsExtensionSettings,
  withMcpAppsCapability,
} from './mcp-apps.capabilities.ts';
import {
  isHtml5Document,
  isMcpAppUri,
  isSafeCspDomain,
  MCP_APP_MIME_TYPE,
  McpAppValidationError,
  parseMcpAppResourceContent,
  parseMcpAppResourceDescriptor,
  parseMcpAppResourceReadResult,
} from './mcp-apps.schema.ts';

const HTML = '<!DOCTYPE html><html><head></head><body>ok</body></html>';

describe('MCP App resource validation', () => {
  test('accepts ui:// descriptors and rejects wrong scheme, MIME or CSP domains', () => {
    const descriptor = parseMcpAppResourceDescriptor({
      uri: 'ui://harnesys/apps/approval-ask',
      name: 'approval_ask',
      title: 'Approval form',
      mimeType: MCP_APP_MIME_TYPE,
      _meta: {
        ui: {
          csp: {
            connectDomains: ['https://api.example.com', 'wss://*.socket.example.com'],
            resourceDomains: ['https://cdn.example.com:8443'],
          },
          permissions: { clipboardWrite: {} },
          prefersBorder: false,
        },
      },
    });
    expect(descriptor.uri).toBe('ui://harnesys/apps/approval-ask');
    expect(descriptor._meta?.ui?.csp?.connectDomains).toEqual([
      'https://api.example.com',
      'wss://*.socket.example.com',
    ]);
    expect(isSafeCspDomain('https://cdn.example.com:8443')).toBe(true);
    expect(isSafeCspDomain('*')).toBe(false);
    expect(isSafeCspDomain("https://x.com; script-src 'unsafe-eval'")).toBe(false);
    expect(isSafeCspDomain('javascript:alert(1)')).toBe(false);
    expect(isMcpAppUri('https://example.com/app')).toBe(false);
    expect(isMcpAppUri('ui://')).toBe(false);
    expect(() =>
      parseMcpAppResourceDescriptor({
        uri: 'https://example.com/app',
        name: 'bad',
        mimeType: MCP_APP_MIME_TYPE,
      }),
    ).toThrow(McpAppValidationError);
    expect(() =>
      parseMcpAppResourceDescriptor({
        uri: 'ui://harnesys/apps/x',
        name: 'bad',
        mimeType: 'text/html',
      }),
    ).toThrow(McpAppValidationError);
  });

  test('validates HTML content shape, size and CSP metadata', () => {
    const content = parseMcpAppResourceContent({
      uri: 'ui://harnesys/apps/x',
      mimeType: MCP_APP_MIME_TYPE,
      text: HTML,
      _meta: { ui: { csp: { resourceDomains: ['https://cdn.example.com'] } } },
    });
    expect(content.text).toBe(HTML);
    expect(
      parseMcpAppResourceContent({
        uri: 'ui://harnesys/apps/x',
        mimeType: MCP_APP_MIME_TYPE,
        blob: Buffer.from(HTML).toString('base64'),
      }).blob?.length,
    ).toBeGreaterThan(0);
    expect(isHtml5Document(HTML)).toBe(true);
    expect(isHtml5Document('<div>fragment</div>')).toBe(false);
    for (const bad of [
      { uri: 'ui://harnesys/apps/x', mimeType: MCP_APP_MIME_TYPE },
      { uri: 'ui://harnesys/apps/x', mimeType: MCP_APP_MIME_TYPE, text: '' },
      { uri: 'ui://harnesys/apps/x', mimeType: MCP_APP_MIME_TYPE, text: '<div>x</div>' },
      { uri: 'ui://harnesys/apps/x', mimeType: MCP_APP_MIME_TYPE, text: HTML, blob: 'AAAA' },
      { uri: 'ui://harnesys/apps/x', mimeType: MCP_APP_MIME_TYPE, blob: 'not base64!' },
      {
        uri: 'ui://harnesys/apps/x',
        mimeType: MCP_APP_MIME_TYPE,
        text: HTML,
        _meta: { ui: { csp: { connectDomains: ['https://x.com;bad'] } } },
      },
    ]) {
      expect(() => parseMcpAppResourceContent(bad)).toThrow(McpAppValidationError);
    }
  });

  test('parses resources/read results for a requested ui:// URI including blob and metadata', () => {
    const result = parseMcpAppResourceReadResult('ui://harnesys/apps/x', {
      contents: [
        {
          uri: 'ui://harnesys/apps/x',
          mimeType: MCP_APP_MIME_TYPE,
          text: HTML,
          _meta: { ui: { prefersBorder: true } },
        },
      ],
    });
    expect(result.html).toBe(HTML);
    expect(result.meta?.prefersBorder).toBe(true);
    const fromBlob = parseMcpAppResourceReadResult('ui://harnesys/apps/x', {
      contents: [
        {
          uri: 'ui://harnesys/apps/x',
          mimeType: MCP_APP_MIME_TYPE,
          blob: Buffer.from(HTML).toString('base64'),
        },
      ],
    });
    expect(fromBlob.html).toBe(HTML);
    expect(() => parseMcpAppResourceReadResult('ui://harnesys/apps/x', { contents: [] })).toThrow(
      McpAppValidationError,
    );
  });

  test('advertises the extension capabilities and detects legacy _meta placement', () => {
    expect(mcpAppsClientCapability()).toEqual({
      extensions: {
        'io.modelcontextprotocol/ui': { mimeTypes: ['text/html;profile=mcp-app'] },
      },
    });
    expect(clientSupportsMcpApps(mcpAppsClientCapability())).toBe(true);
    expect(
      clientSupportsMcpApps({
        _meta: { 'io.modelcontextprotocol/ui': { mimeTypes: [MCP_APP_MIME_TYPE] } },
      }),
    ).toBe(true);
    expect(
      clientSupportsMcpApps({
        extensions: { 'io.modelcontextprotocol/ui': { mimeTypes: ['text/html'] } },
      }),
    ).toBe(false);
    expect(clientSupportsMcpApps({})).toBe(false);
    expect(mcpAppsExtensionSettings({ _meta: { other: {} } })).toBeNull();
    const merged = withMcpAppsCapability({
      roots: { listChanged: true },
      extensions: {
        'other/ext': { mimeTypes: ['x'] },
        'io.modelcontextprotocol/ui': { mimeTypes: ['text/html'] },
      },
    });
    expect(merged.roots).toEqual({ listChanged: true });
    expect(merged.extensions).toEqual({
      'other/ext': { mimeTypes: ['x'] },
      'io.modelcontextprotocol/ui': { mimeTypes: ['text/html', MCP_APP_MIME_TYPE] },
    });
  });
});
