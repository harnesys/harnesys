import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody } from '@harnesys/contracts';
import { presetToCreateBody } from './create-agent-from-preset.use-case.ts';

function presetOf(
  tools?: string[],
  capabilities?: Record<string, Record<string, unknown> | null>,
): AgentPresetBody {
  return {
    name: 'Worker',
    role: 'dev',
    instructions: 'work',
    ...(tools !== undefined ? { tools } : {}),
    ...(capabilities !== undefined ? { capabilities } : {}),
  };
}

describe('presetToCreateBody tools', () => {
  test('writes the preset tools allowlist into the created agent body', () => {
    const body = presetToCreateBody(presetOf(['read_file', 'shell']), 'Worker', null);
    expect(body.tools).toEqual(['read_file', 'shell']);
  });

  test('leaves tools absent for legacy presets', () => {
    const body = presetToCreateBody(presetOf(), 'Worker', null);
    expect(body.tools).toBeUndefined();
  });
});

describe('presetToCreateBody pack declarations', () => {
  test('marks defined capabilities explicit and keeps tools-only presets off the pack map', () => {
    const explicit = presetToCreateBody(presetOf(undefined, {}), 'Worker', null);
    expect(explicit.config?.capabilitiesJson).toEqual({});
    expect(explicit.config?.capabilitiesExplicit).toBe(true);

    const toolsOnly = presetToCreateBody(presetOf(['read_file']), 'Worker', null);
    expect(toolsOnly.config && 'capabilitiesJson' in toolsOnly.config).toBe(false);
    expect(toolsOnly.config?.capabilitiesExplicit).toBeUndefined();
  });
});
