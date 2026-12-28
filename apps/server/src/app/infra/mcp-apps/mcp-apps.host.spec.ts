import { describe, expect, test } from 'bun:test';
import {
  findMcpAppResourceRefs,
  parseMcpToolsList,
  parseUiResourceDescriptors,
  readMcpAppResource,
} from './mcp-apps.host.ts';
import { MCP_APP_MIME_TYPE, McpAppValidationError } from './mcp-apps.schema.ts';

const HTML = '<!DOCTYPE html><html><body>hi</body></html>';
const UI_URI = 'ui://weather/dashboard';

describe('MCP Apps tools/list and resources parsing', () => {
  test('parses tool UI metadata, visibility defaults and legacy resourceUri key', () => {
    const parsed = parseMcpToolsList({
      tools: [
        {
          name: 'get_weather',
          description: 'Weather',
          inputSchema: { type: 'object' },
          _meta: { ui: { resourceUri: UI_URI } },
        },
        {
          name: 'refresh_dashboard',
          _meta: { ui: { resourceUri: UI_URI, visibility: ['app'] } },
        },
        {
          name: 'legacy_weather',
          _meta: { 'ui/resourceUri': UI_URI },
        },
        { name: 'plain_tool' },
      ],
    });
    expect(parsed.tools.map((tool) => tool.name)).toEqual([
      'get_weather',
      'refresh_dashboard',
      'legacy_weather',
      'plain_tool',
    ]);
    expect(parsed.tools[0]?.ui).toEqual({
      resourceUri: UI_URI,
      visibility: ['model', 'app'],
    });
    expect(parsed.tools[2]?.ui?.resourceUri).toBe(UI_URI);
    expect(parsed.modelVisible.map((tool) => tool.name)).toEqual([
      'get_weather',
      'legacy_weather',
      'plain_tool',
    ]);
    expect(parsed.appVisible.map((tool) => tool.name)).toEqual([
      'get_weather',
      'refresh_dashboard',
      'legacy_weather',
      'plain_tool',
    ]);
    expect(() =>
      parseMcpToolsList({ tools: [{ name: 'bad', _meta: { ui: { resourceUri: 'http://x' } } }] }),
    ).toThrow(McpAppValidationError);
    expect(() => parseMcpToolsList({})).toThrow(McpAppValidationError);
  });

  test('filters resources/list to valid UI descriptors and reads HTML resources', async () => {
    const descriptors = parseUiResourceDescriptors({
      resources: [
        { uri: UI_URI, name: 'weather', description: 'Dashboard', mimeType: MCP_APP_MIME_TYPE },
        { uri: 'file://readme.md', name: 'readme', mimeType: 'text/markdown' },
      ],
    });
    expect(descriptors).toHaveLength(1);
    expect(descriptors[0]?.uri).toBe(UI_URI);
    const resource = await readMcpAppResource(
      {
        readResource: async (uri) => ({
          contents: [
            {
              uri,
              mimeType: MCP_APP_MIME_TYPE,
              text: HTML,
              _meta: { ui: { csp: { connectDomains: ['https://api.example.com'] } } },
            },
          ],
        }),
      },
      UI_URI,
    );
    expect(resource.html).toBe(HTML);
    expect(resource.meta?.csp?.connectDomains).toEqual(['https://api.example.com']);
    await expect(
      readMcpAppResource({ readResource: async () => ({ contents: [] }) }, UI_URI),
    ).rejects.toBeInstanceOf(McpAppValidationError);
    expect(() => parseUiResourceDescriptors({ resources: 'bad' })).toThrow(McpAppValidationError);
  });
});

describe('findMcpAppResourceRefs', () => {
  test('finds tool, result, resource_link and embedded resource UI refs without duplicates', () => {
    const refs = findMcpAppResourceRefs(
      {
        content: [
          { type: 'text', text: 'fallback' },
          {
            type: 'resource_link',
            uri: UI_URI,
            name: 'weather',
            mimeType: MCP_APP_MIME_TYPE,
          },
          {
            type: 'resource_link',
            uri: 'ui://ignored/link',
            mimeType: 'text/html',
          },
          {
            type: 'resource',
            resource: {
              uri: 'ui://embedded/card',
              mimeType: MCP_APP_MIME_TYPE,
              text: HTML,
            },
          },
        ],
        _meta: { ui: { resourceUri: 'ui://result/meta' } },
      },
      { toolResourceUri: UI_URI },
    );
    expect(refs.map((ref) => ref.uri)).toEqual([UI_URI, 'ui://result/meta', 'ui://embedded/card']);
    expect(refs[0]?.source).toBe('tool_meta');
    expect(refs[0]?.name).toBe('weather');
    expect(refs[1]?.source).toBe('result_meta');
    expect(refs[2]?.source).toBe('embedded_resource');
    expect(refs[2]?.html).toBe(HTML);
  });

  test('accepts legacy result _meta key and ignores malformed refs', () => {
    const refs = findMcpAppResourceRefs({
      _meta: { 'ui/resourceUri': 'ui://legacy/result' },
      content: [
        { type: 'resource_link', uri: 'https://not-ui.example', mimeType: MCP_APP_MIME_TYPE },
        { type: 'resource_link', uri: 'not-a-uri', mimeType: MCP_APP_MIME_TYPE },
      ],
    });
    expect(refs).toEqual([
      { uri: 'ui://legacy/result', mimeType: MCP_APP_MIME_TYPE, source: 'result_meta' },
    ]);
    expect(findMcpAppResourceRefs(null)).toEqual([]);
  });
});
