import { describe, expect, test } from 'bun:test';
import {
  MAX_TOOL_GUARD_RULES,
  matchPathGlob,
  matchToolGlob,
  validateToolGuardRules,
} from './tool-guard.ts';

describe('validateToolGuardRules', () => {
  test('normalizes valid rules', () => {
    expect(
      validateToolGuardRules([
        { id: ' a ', tool: ' edit_* ', path: ' **/*.spec.ts ', decision: 'deny', reason: ' no ' },
        { tool: '*', decision: 'allow' },
      ]),
    ).toEqual({
      rules: [
        {
          id: 'a',
          tool: 'edit_*',
          path: '**/*.spec.ts',
          decision: 'deny',
          reason: 'no',
        },
        { tool: '*', decision: 'allow' },
      ],
    });
  });

  test('rejects invalid fields with exact paths', () => {
    expect(validateToolGuardRules([{ tool: '', decision: 'deny' }])).toEqual({
      error: 'guards[0].tool is required and must be a non-empty string',
    });
    expect(
      validateToolGuardRules([{ tool: 'edit_file', decision: 'deny', path: '[oops' }]),
    ).toEqual({
      error: 'guards[0].path is not a valid glob: unclosed character class',
    });
    expect(
      validateToolGuardRules([
        { id: 'dup', tool: 'read_file', decision: 'allow' },
        { id: 'dup', tool: 'edit_file', decision: 'deny' },
      ]),
    ).toEqual({ error: 'guards[1].id duplicates "dup"' });
    expect(validateToolGuardRules([{ tool: 'edit_file', decision: 'ask' }])).toEqual({
      error: 'guards[0].decision must be allow or deny',
    });
    expect(
      validateToolGuardRules([{ tool: 'edit_file', decision: 'deny', path: '../secret/**' }]),
    ).toEqual({ error: 'guards[0].path must not contain ".." segments' });
    const many = Array.from({ length: MAX_TOOL_GUARD_RULES + 1 }, (_, index) => ({
      tool: `tool_${index}`,
      decision: 'deny',
    }));
    expect(validateToolGuardRules(many)).toEqual({
      error: `guards allows at most ${MAX_TOOL_GUARD_RULES} rules (got ${MAX_TOOL_GUARD_RULES + 1})`,
    });
  });

  test('matches tool and path globs', () => {
    expect(matchToolGlob('edit_file', 'edit_*')).toBe(true);
    expect(matchToolGlob('read_file', 'edit_*')).toBe(false);
    expect(matchPathGlob('/work/src/app.spec.ts', '/work/**/*.spec.ts')).toBe(true);
    expect(matchPathGlob('/work/app.spec.ts', '/work/**/*.spec.ts')).toBe(true);
    expect(matchPathGlob('/work/src/app.ts', '/work/**/*.spec.ts')).toBe(false);
  });
});
