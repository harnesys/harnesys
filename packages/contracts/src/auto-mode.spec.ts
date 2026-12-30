import { describe, expect, test } from 'bun:test';
import { AgentConfigSchema } from './agent.ts';
import {
  AgentAutoModeOverrideSchema,
  AUTO_MODE_PROMPT_MAX,
  AutoModeSettingsSchema,
  DEFAULT_AUTO_MODE_SETTINGS,
} from './auto-mode.ts';
import {
  applyOrgSettingsPatch,
  OrgSettingsPatchSchema,
  OrgSettingsSchema,
} from './org-settings.ts';

describe('auto mode settings', () => {
  test('defaults to disabled with automatic model and built-in prompt', () => {
    expect(OrgSettingsSchema.parse({}).autoMode).toEqual(DEFAULT_AUTO_MODE_SETTINGS);
    expect(DEFAULT_AUTO_MODE_SETTINGS).toEqual({ enabled: false, modelId: '', prompt: '' });
  });

  test('org patch updates and clears the auto mode category without touching other fields', () => {
    const defaults = OrgSettingsSchema.parse({});
    const enabled = applyOrgSettingsPatch(defaults, {
      autoMode: { enabled: true, modelId: 'm-1', prompt: 'Allow reads only.' },
    });
    expect(enabled.autoMode).toEqual({
      enabled: true,
      modelId: 'm-1',
      prompt: 'Allow reads only.',
    });
    const cleared = applyOrgSettingsPatch(enabled, { autoMode: { prompt: '' } });
    expect(cleared.autoMode).toEqual({ enabled: true, modelId: 'm-1', prompt: '' });
    expect(OrgSettingsPatchSchema.safeParse({ autoMode: { enabled: true } }).success).toBe(true);
    expect(
      AutoModeSettingsSchema.safeParse({ prompt: 'x'.repeat(AUTO_MODE_PROMPT_MAX + 1) }).success,
    ).toBe(false);
  });

  test('agent override schema accepts partial fields and rejects unknown keys', () => {
    expect(AgentAutoModeOverrideSchema.parse({ enabled: false })).toEqual({ enabled: false });
    expect(AgentAutoModeOverrideSchema.parse({ modelId: 'm-1', prompt: 'custom' })).toEqual({
      modelId: 'm-1',
      prompt: 'custom',
    });
    expect(AgentAutoModeOverrideSchema.safeParse({ enabled: 'yes' }).success).toBe(false);
    expect(AgentAutoModeOverrideSchema.safeParse({ prompt: 'x', extra: true }).success).toBe(false);
  });

  test('agent config accepts valid autoModeJson and rejects malformed overrides', () => {
    expect(
      AgentConfigSchema.safeParse({ autoModeJson: { enabled: true, modelId: 'm-1' } }).success,
    ).toBe(true);
    expect(AgentConfigSchema.safeParse({ autoModeJson: { unknown: true } }).success).toBe(false);
    expect(AgentConfigSchema.safeParse({ autoMode: { enabled: 'on' } }).success).toBe(false);
  });
});
