import { describe, expect, test } from 'bun:test';
import { parseBoardRunCap, parseColumnRunCap } from './board-run-cap';

describe('board run cap inputs', () => {
  test('board default requires a positive whole number', () => {
    expect(parseBoardRunCap('10')).toEqual({ ok: true, value: 10 });
    expect(parseBoardRunCap(' 3 ')).toEqual({ ok: true, value: 3 });
    expect(parseBoardRunCap('')).toEqual({ ok: false });
    expect(parseBoardRunCap('0')).toEqual({ ok: false });
    expect(parseBoardRunCap('1.5')).toEqual({ ok: false });
  });

  test('column override allows blank to fall back to the board default', () => {
    expect(parseColumnRunCap('')).toEqual({ ok: true, value: null });
    expect(parseColumnRunCap('5')).toEqual({ ok: true, value: 5 });
    expect(parseColumnRunCap('0')).toEqual({ ok: false });
  });
});
