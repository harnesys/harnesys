import { describe, expect, test } from 'bun:test';
import type { AgentPresetBody } from '@harnesys/contracts';
import { AgentValidationException } from '../../domain/agent/agent.error.ts';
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

describe('presetToCreateBody extension fields', () => {
  test('maps toolOutput, modes, defaultModeId, selfAdministration and exposure settings', () => {
    const preset: AgentPresetBody = {
      ...presetOf(),
      toolOutput: { maxChars: 4000, redactSecrets: true },
      modes: [
        {
          id: 'plan',
          name: ' Plan ',
          description: 'Read only planning',
          instructions: 'Think first',
          skills: ['issue-ops'],
          tools: ['read_file'],
          packs: { core: true },
          disabledTools: ['shell'],
          exposure: { read_file: 'direct' },
          exposureDefault: 'deferred',
          permissions: { 'fs.write': 'deny' },
        },
      ],
      defaultModeId: 'plan',
      selfAdministrationEnabled: true,
      exposure: { shell: 'deferred' },
      exposureDefault: 'direct',
    };

    const body = presetToCreateBody(preset, 'Worker', null);

    expect(body.config?.toolOutput).toEqual({ maxChars: 4000, redactSecrets: true });
    expect(body.config?.modesJson).toEqual([
      {
        id: 'plan',
        name: 'Plan',
        description: 'Read only planning',
        instructions: 'Think first',
        skills: ['issue-ops'],
        tools: ['read_file'],
        packs: { core: true },
        disabledTools: ['shell'],
        exposure: { read_file: 'direct' },
        exposureDefault: 'deferred',
        permissions: { 'fs.write': 'deny' },
      },
    ]);
    expect(body.defaultModeId).toBe('plan');
    expect(body.selfAdministrationEnabled).toBe(true);
    expect(body.exposure).toEqual({ shell: 'deferred' });
    expect(body.exposureDefault).toBe('direct');
  });

  test('rejects invalid modes with preset context', () => {
    const preset: AgentPresetBody = {
      ...presetOf(),
      modes: [{ id: 'default', name: 'Reserved' }],
    };

    expect(() => presetToCreateBody(preset, 'Worker', null)).toThrow(AgentValidationException);
    expect(() => presetToCreateBody(preset, 'Worker', null)).toThrow(/invalid preset modes/);
  });

  test('rejects duplicate mode ids', () => {
    const preset: AgentPresetBody = {
      ...presetOf(),
      modes: [
        { id: 'plan', name: 'Plan' },
        { id: 'plan', name: 'Other' },
      ],
    };

    expect(() => presetToCreateBody(preset, 'Worker', null)).toThrow(/duplicate mode id "plan"/);
  });

  test('keeps legacy presets without extension fields unchanged', () => {
    const body = presetToCreateBody(presetOf(), 'Worker', null);

    expect(body.defaultModeId).toBeUndefined();
    expect(body.selfAdministrationEnabled).toBeUndefined();
    expect(body.exposure).toBeUndefined();
    expect(body.exposureDefault).toBeUndefined();
    expect(body.config?.modesJson).toBeUndefined();
    expect(body.config?.toolOutput).toBeUndefined();
  });
});
