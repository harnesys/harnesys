import { describe, expect, test } from 'bun:test';
import { parseJsonInspectorText } from './workflow-inspector-data-fields';

describe('parseJsonInspectorText', () => {
  test('rejects empty input by default', () => {
    expect(parseJsonInspectorText('')).toEqual({ ok: false, error: 'Value is required' });
    expect(parseJsonInspectorText('   ')).toEqual({ ok: false, error: 'Value is required' });
  });

  test('allows empty input when requested', () => {
    expect(parseJsonInspectorText('', { allowEmpty: true })).toEqual({
      ok: true,
      value: undefined,
    });
    expect(parseJsonInspectorText('   ', { allowEmpty: true })).toEqual({
      ok: true,
      value: undefined,
    });
  });

  test('parses valid JSON and reports parse errors', () => {
    expect(parseJsonInspectorText('{"type":"object"}', { allowEmpty: true })).toEqual({
      ok: true,
      value: { type: 'object' },
    });
    const invalid = parseJsonInspectorText('{bad');
    expect(invalid.ok).toBe(false);
    if (!invalid.ok) {
      expect(invalid.error.length).toBeGreaterThan(0);
    }
  });
});
