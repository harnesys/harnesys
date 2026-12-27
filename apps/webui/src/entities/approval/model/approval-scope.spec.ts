import { describe, expect, test } from 'bun:test';
import { defaultShellScope, shellScopeHint, shellScopeOptions } from './approval-scope';

describe('shellScopeHint', () => {
  test('describes the default program scope for a single command', () => {
    const scope = defaultShellScope(shellScopeOptions('git status'));
    expect(shellScopeHint(scope)).toBe('Always allow remembers: Any `git` command (git *)');
  });

  test('describes the segments scope for a command chain', () => {
    const scope = defaultShellScope(shellScopeOptions('git status && npm test'));
    expect(shellScopeHint(scope)).toBe(
      'Always allow remembers: These commands always (git *  npm *)',
    );
  });

  test('returns null when there is no command', () => {
    expect(shellScopeHint(defaultShellScope(shellScopeOptions('')))).toBeNull();
  });
});
