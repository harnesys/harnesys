import { describe, expect, test } from 'bun:test';
import { boxesEqual, clamp, computeCardPosition, targetBox } from './tour-geometry';
import { TOUR_STEPS } from './tour-steps';

const viewport = { width: 1280, height: 800 };
const card = { width: 380, height: 260 };

describe('product tour geometry', () => {
  test('centers the card when there is no target', () => {
    const position = computeCardPosition({
      box: null,
      card,
      viewport,
      step: TOUR_STEPS[0] as (typeof TOUR_STEPS)[number],
    });
    expect(position).toEqual({ left: 450, top: 270 });
  });

  test('places the card to the right of a left-rail target', () => {
    const position = computeCardPosition({
      box: { left: 40, top: 300, width: 28, height: 28 },
      card,
      viewport,
      step: { ...(TOUR_STEPS[0] as (typeof TOUR_STEPS)[number]), placement: 'right' },
    });
    expect(position.left).toBe(84);
    expect(position.top).toBe(184);
  });

  test('moves a bottom placement to a side when there is not enough room', () => {
    const position = computeCardPosition({
      box: { left: 400, top: 620, width: 200, height: 40 },
      card,
      viewport,
      step: { ...(TOUR_STEPS[0] as (typeof TOUR_STEPS)[number]), placement: 'bottom' },
    });
    expect(position.left).toBe(616);
    expect(position.top).toBe(510);
  });

  test('clamps positions inside the viewport on small screens', () => {
    const position = computeCardPosition({
      box: { left: 8, top: 8, width: 40, height: 40 },
      card,
      viewport: { width: 400, height: 700 },
      step: { ...(TOUR_STEPS[0] as (typeof TOUR_STEPS)[number]), placement: 'right' },
    });
    expect(position.left).toBe(12);
    expect(position.top).toBeGreaterThanOrEqual(12);
    expect(position.top + card.height).toBeLessThanOrEqual(700 - 12);
  });

  test('pads target boxes and clamps them to the viewport', () => {
    const element = {
      getBoundingClientRect: () => ({
        left: 2,
        top: 2,
        right: 40,
        bottom: 40,
        width: 38,
        height: 38,
      }),
    };
    const box = targetBox(element, viewport);
    expect(box.left).toBe(4);
    expect(box.top).toBe(4);
    expect(box.width).toBe(44);
    expect(box.height).toBe(44);
  });

  test('compares boxes with floating tolerance and clamps boundaries', () => {
    expect(
      boxesEqual(
        { left: 1, top: 2, width: 3, height: 4 },
        { left: 1.2, top: 2, width: 3, height: 4 },
      ),
    ).toBe(true);
    expect(
      boxesEqual(
        { left: 1, top: 2, width: 3, height: 4 },
        { left: 2, top: 2, width: 3, height: 4 },
      ),
    ).toBe(false);
    expect(clamp(20, 0, 10)).toBe(10);
    expect(clamp(-5, 0, 10)).toBe(0);
  });
});

describe('product tour steps', () => {
  test('use unique ids and center only the welcome and finish steps', () => {
    const ids = TOUR_STEPS.map((step) => step.id);
    expect(new Set(ids).size).toBe(ids.length);
    const centered = TOUR_STEPS.filter((step) => step.placement === 'center').map(
      (step) => step.id,
    );
    expect(centered).toEqual(['welcome', 'finish']);
  });

  test('every spotlight step names a target selector and every fallback is optional', () => {
    for (const step of TOUR_STEPS) {
      if (step.placement === 'center') {
        expect(step.target).toBeUndefined();
        continue;
      }
      expect(step.target).toBeString();
      expect(step.target?.startsWith('[data-tour')).toBe(true);
    }
  });
});
