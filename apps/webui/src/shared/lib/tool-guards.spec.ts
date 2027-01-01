import { describe, expect, test } from 'bun:test';
import {
  blankGuardRule,
  type GuardRuleFields,
  guardRuleFieldsOf,
  guardRuleIssueOf,
  guardRulePreview,
  guardRulesFromConfig,
  guardRuleWireOf,
} from './tool-guards';

function fields(overrides: Partial<GuardRuleFields> = {}): GuardRuleFields {
  return {
    id: 'protect-tests',
    tool: 'edit_*',
    path: '**/*.spec.ts',
    decision: 'deny',
    reason: 'Tests are protected',
    ...overrides,
  };
}

describe('guard rule helpers', () => {
  test('round-trips stored rules and trims omitted optional fields', () => {
    const rule = guardRuleWireOf(
      fields({ id: ' protect ', tool: ' edit_* ', path: ' **/*.spec.ts ', reason: ' no ' }),
    );
    expect(rule).toEqual({
      id: 'protect',
      tool: 'edit_*',
      path: '**/*.spec.ts',
      decision: 'deny',
      reason: 'no',
    });
    expect(guardRuleFieldsOf(rule)).toEqual({
      id: 'protect',
      tool: 'edit_*',
      path: '**/*.spec.ts',
      decision: 'deny',
      reason: 'no',
    });
    expect(guardRuleWireOf(blankGuardRule())).toEqual({ tool: '', decision: 'deny' });
  });

  test('parses config guards and ignores malformed config values', () => {
    expect(
      guardRulesFromConfig({
        guardsJson: [{ id: 'protect', tool: 'edit_*', decision: 'deny' }],
      }),
    ).toEqual([{ id: 'protect', tool: 'edit_*', decision: 'deny' }]);
    expect(guardRulesFromConfig({ guards: 'nope' })).toEqual([]);
    expect(guardRulesFromConfig({})).toEqual([]);
  });

  test('reports the first field issue with a readable message', () => {
    expect(guardRuleIssueOf([fields()])).toBeNull();
    expect(guardRuleIssueOf([fields({ tool: '' })])).toEqual({
      index: 0,
      field: 'tool',
      message: 'Tool name or glob is required',
    });
    expect(guardRuleIssueOf([fields({ path: '[broken' })])).toEqual({
      index: 0,
      field: 'path',
      message: 'Invalid path glob: unclosed character class',
    });
    expect(guardRuleIssueOf([fields(), fields({ id: 'protect-tests' })])).toEqual({
      index: 1,
      field: 'id',
      message: 'Duplicate rule id "protect-tests"',
    });
  });

  test('previews deny and allow rules with the stored denial format', () => {
    expect(guardRulePreview(fields())).toBe(
      'blocked by guard "protect-tests": "edit_*" **/*.spec.ts matches "**/*.spec.ts" — Tests are protected',
    );
    expect(guardRulePreview(fields({ path: '', reason: '' }))).toBe(
      'blocked by guard "protect-tests": "edit_*" matches "edit_*"',
    );
    expect(guardRulePreview(fields({ decision: 'allow' }))).toContain('skips guard denials');
    expect(guardRulePreview(blankGuardRule())).toBe('');
  });
});
