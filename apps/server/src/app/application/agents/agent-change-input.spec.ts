import { describe, expect, test } from 'bun:test';
import { validateConfigGuards, validateGuards, validatePermissions } from './agent-change-input.ts';

describe('validatePermissions', () => {
  test('accepts tool-level and per-action policy keys', () => {
    expect(
      validatePermissions({
        'tool:write_file': 'allow',
        'tool:terminal:read': 'ask',
        'tool:automation_action:rotate_secret': 'deny',
      }),
    ).toEqual({
      'tool:write_file': 'allow',
      'tool:terminal:read': 'ask',
      'tool:automation_action:rotate_secret': 'deny',
    });
  });

  test('trims keys and validates gates', () => {
    expect(validatePermissions({ ' tool:shell ': 'deny' })).toEqual({ 'tool:shell': 'deny' });
    expect(() => validatePermissions({ 'tool:shell': 'maybe' as never })).toThrow(
      'permissions.tool:shell must be allow, ask or deny',
    );
  });

  test('rejects legacy operation keys and malformed keys', () => {
    for (const key of [
      'fs.read',
      'fs.write',
      'process',
      'network',
      'mcp',
      'agents',
      'mcp_manage',
    ]) {
      expect(() => validatePermissions({ [key]: 'allow' })).toThrow('is not a tool policy key');
    }
    for (const key of ['tool:', 'tool::read', 'tool:name:', 'read_file', 'fs.read']) {
      expect(() => validatePermissions({ [key]: 'allow' })).toThrow('is not a tool policy key');
    }
  });

  test('rejects non-object maps', () => {
    expect(() => validatePermissions(null as never)).toThrow('permissions must be an object');
    expect(() => validatePermissions([] as never)).toThrow('permissions must be an object');
  });
});

describe('validateGuards', () => {
  test('accepts and normalizes guard rules', () => {
    expect(
      validateGuards([
        { id: ' protect ', tool: ' edit_* ', path: ' **/*.spec.ts ', decision: 'deny' },
      ]),
    ).toEqual([{ id: 'protect', tool: 'edit_*', path: '**/*.spec.ts', decision: 'deny' }]);
  });

  test('reports exact guard field errors', () => {
    expect(() => validateGuards([{ tool: '', decision: 'deny' }])).toThrow(
      'guards[0].tool is required and must be a non-empty string',
    );
    expect(() => validateGuards([{ tool: 'edit_file', path: '[bad', decision: 'deny' }])).toThrow(
      'guards[0].path is not a valid glob',
    );
    expect(() =>
      validateGuards([
        { id: 'dup', tool: 'edit_file', decision: 'deny' },
        { id: 'dup', tool: 'write_file', decision: 'deny' },
      ]),
    ).toThrow('guards[1].id duplicates "dup"');
  });

  test('validates guards inside config under their config key', () => {
    expect(() =>
      validateConfigGuards({ guardsJson: [{ tool: 'edit_file', decision: 'deny' }] }),
    ).not.toThrow();
    expect(() => validateConfigGuards({ guardsJson: [{ tool: '', decision: 'deny' }] })).toThrow(
      'guardsJson[0].tool is required and must be a non-empty string',
    );
  });
});
