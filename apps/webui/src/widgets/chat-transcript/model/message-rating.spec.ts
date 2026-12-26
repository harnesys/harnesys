import { describe, expect, test } from 'bun:test';
import { toggleMessageRating } from './message-rating';

describe('toggleMessageRating', () => {
  test('clicking the active rating clears it', () => {
    expect(toggleMessageRating(1, 1)).toBeNull();
    expect(toggleMessageRating(0, 0)).toBeNull();
  });

  test('clicking the other rating switches to it', () => {
    expect(toggleMessageRating(1, 0)).toBe(0);
    expect(toggleMessageRating(0, 1)).toBe(1);
    expect(toggleMessageRating(null, 1)).toBe(1);
  });
});
