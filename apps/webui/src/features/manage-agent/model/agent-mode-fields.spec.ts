import { describe, expect, test } from 'bun:test';
import { blankModeFields, fieldsToMode, modeToFields } from './agent-mode-fields';

describe('agent mode permission fields', () => {
  test('loads only tool/action keys and drops legacy operation keys', () => {
    const fields = modeToFields({
      id: 'review',
      name: 'Review',
      permissions: {
        'fs.write': 'ask',
        process: 'ask',
        'tool:shell': 'deny',
        'tool:terminal:read': 'allow',
      },
    });
    expect(fields.permissions).toEqual({
      'tool:shell': 'deny',
      'tool:terminal:read': 'allow',
    });
    expect(fieldsToMode(fields).permissions).toEqual({
      'tool:shell': 'deny',
      'tool:terminal:read': 'allow',
    });
  });

  test('round-trips tool and action policies through fields', () => {
    const mode = {
      id: 'review',
      name: 'Review',
      permissions: {
        'tool:shell': 'deny' as const,
        'tool:terminal:read': 'allow' as const,
        'tool:automation_action:status': 'ask' as const,
      },
    };
    expect(fieldsToMode(modeToFields(mode))).toEqual(mode);
  });

  test('omits an empty permission map and blank modes start with no policies', () => {
    const mode = fieldsToMode({
      ...blankModeFields(),
      id: 'empty',
      name: 'Empty',
    });
    expect(mode.permissions).toBeUndefined();
    expect(blankModeFields().permissions).toEqual({});
  });
});
