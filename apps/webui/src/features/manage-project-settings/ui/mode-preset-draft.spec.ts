import { describe, expect, test } from 'bun:test';
import type { ModeOpPermissions, ModePreset } from '@harnesys/studio-shared';
import { formToDraft, presetToForm } from './mode-preset-draft';

function preset(permissions: ModeOpPermissions): ModePreset {
  return {
    orgId: 'org-1',
    id: 'review',
    name: 'Review',
    permissions,
    builtin: false,
    installedByDefault: false,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
  };
}

describe('mode preset form permissions', () => {
  test('preserves tool and action keys and drops legacy operation keys', () => {
    const form = presetToForm(
      preset({
        'fs.write': 'ask',
        process: 'ask',
        'tool:shell': 'deny',
        'tool:terminal:read': 'allow',
      }),
    );
    expect(form.permissions).toEqual({
      'tool:shell': 'deny',
      'tool:terminal:read': 'allow',
    });
    expect(formToDraft(form).permissions).toEqual({
      'tool:shell': 'deny',
      'tool:terminal:read': 'allow',
    });
  });

  test('a preset with only legacy operation keys sends no legacy gates', () => {
    const form = presetToForm(preset({ 'fs.write': 'ask', network: 'deny' }));
    expect(form.permissions).toEqual({});
    expect(formToDraft(form).permissions).toEqual({});
  });
});
