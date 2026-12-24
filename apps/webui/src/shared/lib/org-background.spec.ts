import { describe, expect, test } from 'bun:test';
import { ENTITY_COLOR_HEX } from '@harnesys/contracts';
import { orgBackgroundPalette } from './org-background';

describe('orgBackgroundPalette', () => {
  test('keeps the organization color as primary', () => {
    const palette = orgBackgroundPalette(ENTITY_COLOR_HEX.azure);
    expect(palette.primary).toBe(ENTITY_COLOR_HEX.azure);
  });

  test('derives distinct soft hues from azure', () => {
    const palette = orgBackgroundPalette(ENTITY_COLOR_HEX.azure);
    const values = new Set(Object.values(palette));
    expect(values.size).toBe(4);
  });

  test('falls back to a hex palette on malformed input', () => {
    expect(orgBackgroundPalette('not-a-color').primary).toMatch(/^#[0-9a-f]{6}$/);
  });
});
