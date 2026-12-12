import { describe, expect, test } from 'bun:test';
import { fractionalDay } from './roadmap-clock.ts';
import { buildTicks, minuteStepMinutes } from './roadmap-ticks.ts';
import type { RoadmapRange, RoadmapTickKind } from './roadmap-time.ts';

const NEW_YORK = 'America/New_York';

function rangeOf(
  startIso: string,
  endIso: string,
  pxPerDay: number,
  tickKind: RoadmapTickKind,
): RoadmapRange {
  return {
    start: fractionalDay(Date.parse(startIso)),
    end: fractionalDay(Date.parse(endIso)),
    pxPerDay,
    tickKind,
  };
}

function fullWindow(range: RoadmapRange) {
  return { start: range.start, end: range.end };
}

function sumWidths(ticks: { width: number }[]): number {
  return ticks.reduce((total, tick) => total + tick.width, 0);
}

describe('roadmap ticks', () => {
  test('minute and hour ticks cover the window and the range width', () => {
    const minuteRange = rangeOf(
      '2026-03-06T00:00:00.000Z',
      '2026-03-08T00:00:00.000Z',
      2880,
      'minute',
    );
    const minuteTicks = buildTicks(minuteRange, 'UTC', fullWindow(minuteRange));
    expect(minuteTicks.slice.items).toHaveLength(2 * 96);
    expect(sumWidths(minuteTicks.slice.items)).toBeCloseTo(minuteRange.end - minuteRange.start, 10);
    expect(minuteTicks.slice.lead).toBe(0);
    expect(minuteTicks.slice.trail).toBe(0);
    expect(minuteStepMinutes(2880)).toBe(15);
    expect(minuteStepMinutes(4320)).toBe(5);
    expect(minuteStepMinutes(21_600)).toBe(1);

    const fiveRange = rangeOf(
      '2026-03-06T00:00:00.000Z',
      '2026-03-08T00:00:00.000Z',
      14_400,
      'minute',
    );
    const fiveTicks = buildTicks(fiveRange, 'UTC', fullWindow(fiveRange));
    expect(fiveTicks.slice.items).toHaveLength(2 * 288);
    expect(sumWidths(fiveTicks.slice.items)).toBeCloseTo(fiveRange.end - fiveRange.start, 10);

    const oneRange = rangeOf(
      '2026-03-06T00:00:00.000Z',
      '2026-03-08T00:00:00.000Z',
      43_200,
      'minute',
    );
    const oneTicks = buildTicks(oneRange, 'UTC', fullWindow(oneRange));
    expect(oneTicks.slice.items).toHaveLength(2 * 1440);
    expect(sumWidths(oneTicks.slice.items)).toBeCloseTo(oneRange.end - oneRange.start, 10);

    const hourRange = rangeOf('2026-03-06T00:00:00.000Z', '2026-03-08T00:00:00.000Z', 720, 'hour');
    const hourTicks = buildTicks(hourRange, 'UTC', fullWindow(hourRange));
    expect(hourTicks.slice.items).toHaveLength(48);
    expect(sumWidths(hourTicks.slice.items)).toBeCloseTo(hourRange.end - hourRange.start, 10);
    const partial = buildTicks(hourRange, 'UTC', {
      start: hourRange.start + 0.5,
      end: hourRange.start + 1.5,
    });
    expect(partial.slice.items.length).toBeGreaterThan(0);
    expect(partial.slice.lead + sumWidths(partial.slice.items) + partial.slice.trail).toBeCloseTo(
      hourRange.end - hourRange.start,
      10,
    );
  });

  test('150-day minute range generates only the visible window', () => {
    const range = rangeOf('2025-01-01T00:00:00.000Z', '2025-06-01T00:00:00.000Z', 21_600, 'minute');
    const window = { start: range.start + 74.9, end: range.start + 75.1 };
    const ticks = buildTicks(range, 'UTC', window);
    expect(ticks.slice.items.length).toBeGreaterThan(0);
    expect(ticks.slice.items.length).toBeLessThan(500);
    expect(ticks.slice.lead).toBeGreaterThan(0);
    expect(ticks.slice.trail).toBeGreaterThan(0);
    expect(ticks.slice.lead + sumWidths(ticks.slice.items) + ticks.slice.trail).toBeCloseTo(
      range.end - range.start,
      10,
    );
  });

  test('minute labels keep a global phase while panning', () => {
    const range = rangeOf('2026-03-06T10:00:00.000Z', '2026-03-06T12:00:00.000Z', 21_600, 'minute');
    const first = buildTicks(range, 'UTC', { start: range.start + 0.4, end: range.start + 0.6 });
    const second = buildTicks(range, 'UTC', { start: range.start + 0.45, end: range.start + 0.65 });
    const labels = new Map(first.slice.items.map((tick) => [tick.index, tick.label]));
    for (const tick of second.slice.items) {
      const expected = labels.get(tick.index);
      if (expected !== undefined) {
        expect(tick.label).toBe(expected);
      }
    }
    for (const tick of first.slice.items) {
      if (tick.label !== '') {
        expect(Math.round(tick.index * 1440) % 2).toBe(0);
      }
    }
  });

  test('hour bands split at local midnight', () => {
    const range = rangeOf('2026-03-06T20:00:00.000Z', '2026-03-07T04:00:00.000Z', 720, 'hour');
    const ticks = buildTicks(range, 'UTC', fullWindow(range));
    expect(ticks.band.items.map((band) => band.label)).toEqual(['Fri, Mar 6', 'Sat, Mar 7']);
    expect(ticks.band.items[0]?.width).toBeCloseTo(4 / 24, 10);
    expect(ticks.band.items[1]?.width).toBeCloseTo(4 / 24, 10);
    expect(ticks.band.lead + sumWidths(ticks.band.items) + ticks.band.trail).toBeCloseTo(
      range.end - range.start,
      10,
    );
  });

  test('band window keeps the containing period and both edges', () => {
    const range = rangeOf('2026-02-15T00:00:00.000Z', '2026-04-15T00:00:00.000Z', 2.6, 'month');
    const window = { start: range.start + 10, end: range.start + 20 };
    const ticks = buildTicks(range, 'UTC', window);
    expect(ticks.band.items.length).toBeGreaterThan(0);
    expect(ticks.band.lead + sumWidths(ticks.band.items) + ticks.band.trail).toBeCloseTo(
      range.end - range.start,
      10,
    );
    const first = ticks.band.items[0];
    expect(first === undefined ? null : first.index <= window.start).toBe(true);
  });

  test('day ticks keep the 23 hour spring-forward day in America/New_York', () => {
    const range = rangeOf('2026-03-07T05:00:00.000Z', '2026-03-10T04:00:00.000Z', 28, 'day');
    const ticks = buildTicks(range, NEW_YORK, fullWindow(range));
    expect(ticks.slice.items).toHaveLength(3);
    expect(ticks.slice.items[0]?.width).toBeCloseTo(1, 10);
    expect(ticks.slice.items[1]?.width).toBeCloseTo(23 / 24, 10);
    expect(ticks.slice.items[2]?.width).toBeCloseTo(1, 10);
    expect(sumWidths(ticks.slice.items)).toBeCloseTo(range.end - range.start, 10);

    const dstDay = rangeOf('2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z', 720, 'hour');
    const hourTicks = buildTicks(dstDay, NEW_YORK, fullWindow(dstDay));
    expect(hourTicks.slice.items).toHaveLength(23);
    expect(sumWidths(hourTicks.slice.items)).toBeCloseTo(23 / 24, 10);
  });
});
