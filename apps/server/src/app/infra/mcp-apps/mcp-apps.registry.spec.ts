import { describe, expect, test } from 'bun:test';
import {
  createHarnesysMcpAppsRegistry,
  HARNESYS_AGENT_RESULT_URI,
  HARNESYS_APPROVAL_ASK_URI,
  mcpAppToolMeta,
} from './mcp-apps.registry.ts';
import { MCP_APP_MIME_TYPE, McpAppValidationError } from './mcp-apps.schema.ts';

describe('McpAppsRegistry', () => {
  test('registers Harnesys approval and result-card apps with valid descriptors', () => {
    const registry = createHarnesysMcpAppsRegistry();
    const descriptors = registry.list();
    expect(descriptors.map((item) => item.uri)).toEqual([
      HARNESYS_APPROVAL_ASK_URI,
      HARNESYS_AGENT_RESULT_URI,
    ]);
    expect(descriptors.every((item) => item.mimeType === MCP_APP_MIME_TYPE)).toBe(true);
    expect(descriptors.every((item) => item.uri.startsWith('ui://'))).toBe(true);
  });

  test('builds safe read results and HTML resources', () => {
    const registry = createHarnesysMcpAppsRegistry();
    const built = registry.build(HARNESYS_APPROVAL_ASK_URI, {
      approvalId: 'appr-9',
      question: 'Run command?',
      options: [{ id: 'approve', label: 'Approve' }],
      allowFreeText: true,
    });
    expect(built.sandbox).toBe('allow-scripts');
    expect(built.content.uri).toBe(HARNESYS_APPROVAL_ASK_URI);
    expect(built.content.mimeType).toBe(MCP_APP_MIME_TYPE);
    expect(built.content.text).toContain('Run command?');
    expect(built.content.text).toContain('<!DOCTYPE html>');
    expect(built.readResult.contents).toEqual([built.content]);
    const read = registry.readResult(HARNESYS_AGENT_RESULT_URI, {
      title: 'Result',
      status: 'completed',
      summary: 'All good',
    });
    expect(read.contents[0]?.text).toContain('All good');
  });

  test('links tools via _meta.ui.resourceUri and rejects invalid or duplicate definitions', () => {
    const registry = createHarnesysMcpAppsRegistry();
    expect(mcpAppToolMeta(HARNESYS_APPROVAL_ASK_URI)).toEqual({
      ui: { resourceUri: HARNESYS_APPROVAL_ASK_URI, visibility: ['model', 'app'] },
    });
    expect(mcpAppToolMeta(HARNESYS_AGENT_RESULT_URI, ['app'])).toEqual({
      ui: { resourceUri: HARNESYS_AGENT_RESULT_URI, visibility: ['app'] },
    });
    expect(() => mcpAppToolMeta('https://not-ui.example/app')).toThrow(McpAppValidationError);
    expect(() => registry.build('ui://harnesys/apps/missing', {})).toThrow(McpAppValidationError);
    expect(() =>
      registry.register({
        descriptor: {
          uri: HARNESYS_APPROVAL_ASK_URI,
          name: 'duplicate',
          mimeType: MCP_APP_MIME_TYPE,
        },
        render: () => '<!DOCTYPE html><html><body></body></html>',
      }),
    ).toThrow(McpAppValidationError);
  });
});
