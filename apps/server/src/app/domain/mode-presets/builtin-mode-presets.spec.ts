import { describe, expect, test } from 'bun:test';
import { isToolPolicyKey } from 'harnesys';
import { builtinModePresetSeed } from './builtin-mode-presets.ts';

describe('builtinModePresetSeed', () => {
  test('keeps ids, flags and only tool/action policy keys', () => {
    const seeds = builtinModePresetSeed();
    expect(seeds.map((seed) => seed.id)).toEqual(['ask', 'auto', 'plan', 'bypass', 'dont_ask']);
    expect(seeds.filter((seed) => seed.installedByDefault).map((seed) => seed.id)).toEqual([
      'ask',
      'auto',
      'plan',
    ]);
    expect(seeds.every((seed) => seed.builtin)).toBe(true);
    for (const seed of seeds) {
      for (const key of Object.keys(seed.permissions ?? {})) {
        expect(isToolPolicyKey(key)).toBe(true);
      }
    }
  });

  test('ask leaves gates to tool defaults and auto allows workspace file writes', () => {
    const seeds = builtinModePresetSeed();
    const ask = seeds.find((seed) => seed.id === 'ask');
    const auto = seeds.find((seed) => seed.id === 'auto');
    expect(ask?.permissions).toEqual({});
    expect(auto?.permissions).toMatchObject({
      'tool:write_file': 'allow',
      'tool:edit_file': 'allow',
      'tool:delete_file': 'allow',
      'tool:move_file': 'allow',
      'tool:write_docx': 'allow',
      'tool:write_xlsx': 'allow',
    });
    expect(auto?.permissions?.['tool:shell']).toBeUndefined();
  });

  test('bypass allows mutation tools and dont_ask denies shell, network, MCP and agents', () => {
    const seeds = builtinModePresetSeed();
    const bypass = seeds.find((seed) => seed.id === 'bypass');
    const dontAsk = seeds.find((seed) => seed.id === 'dont_ask');
    expect(bypass?.permissions).toMatchObject({
      'tool:write_file': 'allow',
      'tool:shell': 'allow',
      'tool:threads_manage': 'allow',
      'tool:automation_create': 'allow',
    });
    expect(dontAsk?.permissions).toMatchObject({
      'tool:write_file': 'allow',
      'tool:shell': 'deny',
      'tool:fetch': 'deny',
      'tool:web_search': 'deny',
      'tool:mcp': 'deny',
      'tool:agents_spawn': 'deny',
    });
  });
});
