import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { PluginInstallRecord } from '../../domain/plugin/plugin.ts';
import type { LoadedOrgPlugin } from '../../domain/plugin/plugin-runtime.port.ts';
import { buildPluginPrompts } from './plugin-prompts.ts';
import { derivePromptSummary } from './prompt-summary.ts';

describe('prompt summary', () => {
  test('derives a compact single-line excerpt from markdown', () => {
    const summary = derivePromptSummary(
      '# Review\n\n- Check `diff` carefully\n- List [risks](https://example.com)',
    );
    expect(summary).toBe('Review Check diff carefully List risks');
  });

  test('truncates long prompts', () => {
    const summary = derivePromptSummary('word '.repeat(80));
    expect(summary.length).toBeLessThanOrEqual(140);
    expect(summary.endsWith('…')).toBe(true);
  });
});

const PLUGIN_ROOT_VAR = '$' + '{CLAUDE_PLUGIN_ROOT}';
const USER_CONFIG_REGION_VAR = '$' + '{user_config.region}';

describe('buildPluginPrompts', () => {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-prompts-'));
  const file = join(dir, 'review.md');
  writeFileSync(file, '---\ndescription: Review the change\n---\nReview $ARGUMENTS\n!`git diff`\n');
  const record: PluginInstallRecord = {
    orgId: 'org',
    name: 'demo',
    source: 'test',
    revision: '1',
    path: dir,
    dataPath: dir,
    format: 'claude-compat',
    grants: {},
    options: {},
    installedAt: '',
    updatedAt: '',
  };
  const entry: LoadedOrgPlugin = {
    record,
    ir: {
      identity: { name: 'demo' },
      sourceFormat: 'claude-compat',
      components: [
        {
          kind: 'command',
          spec: { id: 'demo:review', name: 'review', file },
          source: { file: 'commands/review.md', pointer: '$' },
          status: 'native',
        },
      ],
      grants: { needsProcess: false, needsNetwork: false },
      diagnostics: [],
    },
    userConfig: { values: {}, sensitiveKeys: new Set<string>() },
  };

  test('maps enabled plugin commands to read-only prompts without shell blocks', () => {
    const prompts = buildPluginPrompts([entry], { demo: true });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toMatchObject({
      id: 'plugin:demo:review',
      name: 'demo:review',
      summary: 'Review the change',
      skills: [],
      origin: { kind: 'plugin', pluginName: 'demo' },
      canEdit: false,
      canDelete: false,
    });
    expect(prompts[0]?.description).toContain('Review $ARGUMENTS');
    expect(prompts[0]?.description).not.toContain('git diff');
  });

  test('skips plugins not enabled for the agent', () => {
    expect(buildPluginPrompts([entry], { demo: false })).toEqual([]);
    expect(buildPluginPrompts([entry], {})).toEqual([]);
  });

  test('substitutes plugin variables and expands user config', () => {
    const variableFile = join(dir, 'vars.md');
    writeFileSync(variableFile, `Read ${PLUGIN_ROOT_VAR}/README.md and ${USER_CONFIG_REGION_VAR}`);
    const configurable: LoadedOrgPlugin = {
      ...entry,
      ir: {
        ...entry.ir,
        components: [
          {
            kind: 'command',
            spec: { id: 'demo:vars', name: 'vars', file: variableFile },
            source: { file: 'commands/vars.md', pointer: '$' },
            status: 'native',
          },
        ],
      },
      userConfig: { values: { region: 'eu' }, sensitiveKeys: new Set<string>() },
    };
    const prompts = buildPluginPrompts([configurable], { demo: true });
    expect(prompts[0]?.description).toBe(`Read ${dir}/README.md and eu`);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });
});
