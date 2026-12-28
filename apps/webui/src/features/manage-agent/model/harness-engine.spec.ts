import { describe, expect, test } from 'bun:test';
import {
  activeHarnessBuiltinTools,
  activeHarnessMcpTools,
  executionRelevantHarnessOptions,
  harnessMcpToolsMode,
  harnessToolOverlaps,
  pruneHarnessOptions,
} from './harness-engine';

describe('harness driver options', () => {
  test('keeps execution-relevant options and drops cosmetic ones', () => {
    const options = executionRelevantHarnessOptions({
      options: [
        { key: 'approvalPolicy', label: 'Approval policy', type: 'select' },
        { key: 'sandbox', label: 'Sandbox', type: 'select' },
        { key: 'allowedTools', label: 'Allowed tools', type: 'string-list' },
        { key: 'fallbackModel', label: 'Fallback model', type: 'text' },
        { key: 'command', label: 'Launch command', type: 'text' },
        { key: 'theme', label: 'Theme', type: 'select' },
        { key: 'layout', label: 'Layout', type: 'text' },
        { key: 'showBanner', label: 'Show banner', type: 'boolean' },
        { key: 'uiDensity', label: 'UI density', type: 'select' },
      ],
    });
    expect(options.map((option) => option.key)).toEqual([
      'approvalPolicy',
      'sandbox',
      'allowedTools',
      'fallbackModel',
      'command',
    ]);
  });

  test('filters tool policy keys out of generic driver options', () => {
    const options = executionRelevantHarnessOptions({
      options: [
        { key: 'mcpToolsMode', label: 'Harnesys MCP tools', type: 'select' },
        { key: 'mcpTools', label: 'MCP tool allowlist', type: 'string-list' },
        { key: 'mcpDenyTools', label: 'MCP tools to deny', type: 'string-list' },
        { key: 'builtinToolsMode', label: 'Built-ins', type: 'select' },
        { key: 'sandbox', label: 'Sandbox', type: 'select' },
      ],
    });
    expect(options.map((option) => option.key)).toEqual(['sandbox']);
  });

  test('derives active MCP/native tools and overlap pairs for composition presets', () => {
    const driver = {
      builtinTools: [
        {
          id: 'shell',
          label: 'Shell',
          overlaps: ['shell', 'shell_check'],
          toggleable: true,
        },
        {
          id: 'read',
          label: 'Read',
          overlaps: ['read_file'],
          toggleable: true,
        },
        {
          id: 'always',
          label: 'Always',
          overlaps: ['read_file'],
          toggleable: false,
        },
      ],
    };
    expect(harnessMcpToolsMode({ mcpTools: ['read_file'] })).toBe('selected');
    expect(activeHarnessMcpTools({ mcpToolsMode: 'none' }, ['read_file', 'shell'])).toEqual([]);
    expect(
      activeHarnessMcpTools({ mcpToolsMode: 'agent', mcpDenyTools: ['shell'] }, [
        'read_file',
        'shell',
      ]),
    ).toEqual(['read_file']);
    expect(
      activeHarnessMcpTools({ mcpToolsMode: 'selected', mcpTools: ['read_file', 'shell'] }, [
        'read_file',
        'shell',
      ]),
    ).toEqual(['read_file', 'shell']);
    expect(
      activeHarnessBuiltinTools(driver, { builtinToolsMode: 'none' }).map((t) => t.id),
    ).toEqual(['always']);
    expect(
      activeHarnessBuiltinTools(driver, {
        builtinToolsMode: 'selected',
        builtinTools: ['shell'],
      }).map((t) => t.id),
    ).toEqual(['always', 'shell']);
    expect(
      harnessToolOverlaps(driver, { mcpToolsMode: 'agent', mcpDenyTools: [] }, [
        'read_file',
        'shell',
        'shell_check',
      ]).map((entry) => ({ id: entry.builtin.id, tools: entry.tools })),
    ).toEqual([
      { id: 'shell', tools: ['shell', 'shell_check'] },
      { id: 'read', tools: ['read_file'] },
      { id: 'always', tools: ['read_file'] },
    ]);
  });

  test('prunes empty option values and trims lists', () => {
    expect(
      pruneHarnessOptions({
        blank: '  ',
        emptyList: [],
        list: ['a', ' b '],
        enabled: true,
        unset: undefined,
      }),
    ).toEqual({ list: ['a', 'b'], enabled: true });
    expect(pruneHarnessOptions({ blank: '' })).toBeUndefined();
  });
});
