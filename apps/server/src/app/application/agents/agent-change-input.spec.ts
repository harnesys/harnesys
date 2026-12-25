import { describe, expect, test } from 'bun:test';
import { validatePermissions } from './agent-change-input.ts';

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
