import { describe, expect, test } from 'bun:test';
import { MCP_APP_MIME_TYPE } from './mcp-app-csp.ts';
import { parseInlineMcpApps, parseToolOutputPayload } from './mcp-app-inline.ts';

const HTML = '<!DOCTYPE html><html><body>hello</body></html>';
const URI = 'ui://harnesys/apps/approval-ask';

describe('parseInlineMcpApps', () => {
  test('extracts embedded MCP App resources from JSON tool output and validates metadata', () => {
    const output = JSON.stringify({
      content: [
        { type: 'text', text: 'fallback' },
        {
          type: 'resource',
          resource: {
            uri: URI,
            mimeType: MCP_APP_MIME_TYPE,
            text: HTML,
            title: 'Approval',
            name: 'approval_ask',
            _meta: {
              ui: {
                csp: {
                  connectDomains: ['https://api.example.com', 'https://bad.com; script-src *'],
                },
              },
            },
          },
        },
      ],
    });
    const apps = parseInlineMcpApps(output);
    expect(apps).toEqual([
      {
        uri: URI,
        mimeType: MCP_APP_MIME_TYPE,
        html: HTML,
        name: 'approval_ask',
        title: 'Approval',
        csp: { connectDomains: ['https://api.example.com'] },
      },
    ]);
  });

  test('ignores non-app, malformed and external resources and dedupes by uri', () => {
    const apps = parseInlineMcpApps({
      content: [
        {
          type: 'resource',
          resource: { uri: 'ui://x/plain', mimeType: 'text/html', text: HTML },
        },
        {
          type: 'resource',
          resource: { uri: 'https://example.com/a', mimeType: MCP_APP_MIME_TYPE, text: HTML },
        },
        {
          type: 'resource',
          resource: {
            uri: 'ui://x/bad-html',
            mimeType: MCP_APP_MIME_TYPE,
            text: '<div>fragment</div>',
          },
        },
        {
          type: 'resource',
          resource: { uri: 'ui://x/empty', mimeType: MCP_APP_MIME_TYPE, text: '' },
        },
        {
          type: 'resource_link',
          uri: 'ui://x/link-only',
          mimeType: MCP_APP_MIME_TYPE,
        },
        {
          type: 'resource',
          resource: { uri: URI, mimeType: MCP_APP_MIME_TYPE, text: HTML },
        },
        {
          type: 'resource',
          resource: { uri: URI, mimeType: MCP_APP_MIME_TYPE, text: HTML },
        },
      ],
    });
    expect(apps.map((app) => app.uri)).toEqual([URI]);
  });

  test('decodes base64 blobs and prefers result _meta.ui.resourceUri matching resource', () => {
    const blob = Buffer.from(HTML, 'utf8').toString('base64');
    const apps = parseInlineMcpApps({
      _meta: { ui: { resourceUri: 'ui://x/preferred' } },
      content: [
        {
          type: 'resource',
          resource: {
            uri: 'ui://x/other',
            mimeType: MCP_APP_MIME_TYPE,
            text: HTML,
          },
        },
        {
          type: 'resource',
          resource: {
            uri: 'ui://x/preferred',
            mimeType: MCP_APP_MIME_TYPE,
            blob,
          },
        },
      ],
    });
    expect(apps.map((app) => app.uri)).toEqual(['ui://x/preferred']);
    expect(apps[0]?.html).toBe(HTML);
  });

  test('handles arbitrary output values and JSON payload parsing safely', () => {
    expect(parseInlineMcpApps(undefined)).toEqual([]);
    expect(parseInlineMcpApps('plain text')).toEqual([]);
    expect(parseInlineMcpApps('{bad')).toEqual([]);
    expect(parseInlineMcpApps([{ nested: '{"content":[]}' }])).toEqual([]);
    expect(parseToolOutputPayload('{"a":1}')).toEqual({ a: 1 });
    expect(parseToolOutputPayload('not json')).toBe('not json');
    expect(parseToolOutputPayload({ a: 1 })).toEqual({ a: 1 });
  });
});
