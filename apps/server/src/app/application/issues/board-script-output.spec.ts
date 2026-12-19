import { describe, expect, test } from 'bun:test';
import { interpretBoardScriptResult } from './board-script-output.ts';

const base = {
  exitCode: 0,
  stdout: '',
  stderr: '',
  timedOut: false,
  aborted: false,
  durationMs: 12,
};

describe('interpretBoardScriptResult', () => {
  test('reads a declared verdict and diagnostics from exit-0 JSON', () => {
    const result = interpretBoardScriptResult({
      facts: {
        ...base,
        stdout: JSON.stringify({
          verdict: 'valid',
          summary: '3 records checked',
          diagnostics: { issues: [] },
        }),
      },
      declaredVerdicts: ['valid', 'invalid'],
    });
    expect(result.outcome).toBe('completed');
    expect(result.verdict).toBe('valid');
    expect(result.summary).toBe('3 records checked');
    expect(result.diagnostics).toEqual({ issues: [] });
  });

  test('rejects an undeclared verdict as a contract failure, not a business reject', () => {
    const result = interpretBoardScriptResult({
      facts: { ...base, stdout: JSON.stringify({ verdict: 'maybe', summary: 'hm' }) },
      declaredVerdicts: ['valid', 'invalid'],
    });
    expect(result.outcome).toBe('failed');
    expect(result.verdict).toBeNull();
    expect(result.summary).toContain('invalid script verdict');
  });

  test('requires a JSON object when verdicts are declared', () => {
    const result = interpretBoardScriptResult({
      facts: { ...base, stdout: 'valid' },
      declaredVerdicts: ['valid', 'invalid'],
    });
    expect(result.outcome).toBe('failed');
    expect(result.summary).toContain('expected one JSON object');
  });

  test('keeps non-zero exits as failures with stderr detail', () => {
    const result = interpretBoardScriptResult({
      facts: { ...base, exitCode: 2, stderr: 'missing research.json' },
      declaredVerdicts: ['valid', 'invalid'],
    });
    expect(result.outcome).toBe('failed');
    expect(result.verdict).toBeNull();
    expect(result.summary).toContain('exit 2');
    expect(result.summary).toContain('missing research.json');
  });

  test('separates timeouts, spawn failures and cancellation', () => {
    expect(
      interpretBoardScriptResult({
        facts: { ...base, timedOut: true },
        declaredVerdicts: [],
      }).outcome,
    ).toBe('timeout');
    expect(
      interpretBoardScriptResult({
        facts: { ...base, spawnError: 'ENOENT' },
        declaredVerdicts: [],
      }).outcome,
    ).toBe('failed');
    expect(
      interpretBoardScriptResult({
        facts: { ...base, aborted: true },
        declaredVerdicts: [],
      }).outcome,
    ).toBe('cancelled');
  });

  test('without declared verdicts plain text stdout completes with a summary', () => {
    const result = interpretBoardScriptResult({
      facts: { ...base, stdout: 'everything is fine\nsecond line' },
      declaredVerdicts: [],
    });
    expect(result.outcome).toBe('completed');
    expect(result.verdict).toBeNull();
    expect(result.summary).toContain('everything is fine');
  });
});
