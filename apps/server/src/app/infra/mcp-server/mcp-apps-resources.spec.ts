import { describe, expect, test } from 'bun:test';
import { MCP_APP_MIME_TYPE } from '../mcp-apps/index.ts';
import { createHarnesysMcpAppsResourceProvider } from './mcp-apps-resources.ts';

const SCOPE = {
  tokenId: 'tok',
  orgId: 'org',
  agentId: 'agent',
  label: null,
  scopes: {},
};

describe('createHarnesysMcpAppsResourceProvider', () => {
  test('lists and reads Harnesys ui:// app resources', async () => {
    const provider = createHarnesysMcpAppsResourceProvider();
    const listed = await provider.list(SCOPE);
    const uris = listed.map((resource) => resource.uri);
    expect(uris).toContain('ui://harnesys/apps/approval-ask');
    expect(uris).toContain('ui://harnesys/apps/agent-result-card');
    expect(listed.every((resource) => resource.mimeType === MCP_APP_MIME_TYPE)).toBe(true);
    expect(
      listed.find((resource) => resource.uri === 'ui://harnesys/apps/approval-ask'),
    ).toMatchObject({ _meta: { ui: { csp: {}, prefersBorder: false } } });

    const read = await provider.read(SCOPE, 'ui://harnesys/apps/approval-ask');
    expect(read?.contents[0]).toMatchObject({
      uri: 'ui://harnesys/apps/approval-ask',
      mimeType: MCP_APP_MIME_TYPE,
      _meta: { ui: { csp: {}, prefersBorder: false } },
    });
    expect(read?.contents[0]?.text?.toLowerCase()).toContain('<!doctype html>');
    expect(await provider.read(SCOPE, 'ui://unknown/app')).toBeNull();
  });
});
