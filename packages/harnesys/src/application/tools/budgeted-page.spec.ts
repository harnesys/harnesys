import { describe, expect, test } from 'bun:test';
import { buildBudgetedPage, PAGE_ENVELOPE_RESERVE_CHARS } from './budgeted-page.ts';

interface Row {
  name: string;
  pad: string;
}

function rows(count: number, padChars: number): Row[] {
  return Array.from({ length: count }, (_, i) => ({
    name: `tool_${String(i).padStart(3, '0')}`,
    pad: 'x'.repeat(padChars),
  }));
}

function pages<T>(
  matched: readonly T[],
  limit: number,
  budget: number,
  rowChars?: (row: T) => number,
): T[][] {
  const collected: T[][] = [];
  let offset = 0;
  for (;;) {
    const page = buildBudgetedPage(matched, { offset, limit, budget }, rowChars);
    if (page.count === 0) {
      break;
    }
    collected.push(page.rows);
    if (page.nextOffset === undefined) {
      break;
    }
    offset = page.nextOffset;
  }
  return collected;
}

describe('buildBudgetedPage', () => {
  test('window cap: limit bounds the page while the budget allows more', () => {
    const matched = rows(300, 8);
    const page = buildBudgetedPage(matched, { offset: 0, limit: 100, budget: 30000 });
    expect(page.count).toBe(100);
    expect(page.rows.length).toBe(100);
    expect(page.total).toBe(300);
    expect(page.nextOffset).toBe(100);
  });

  test('row budget: count drops below limit with whole rows and a continuing nextOffset', () => {
    const matched = rows(200, 400);
    const budget = 12000;
    const effective = budget - PAGE_ENVELOPE_RESERVE_CHARS;
    const page = buildBudgetedPage(matched, { offset: 0, limit: 200, budget });
    expect(page.count).toBeGreaterThan(0);
    expect(page.count).toBeLessThan(200);
    const serialized = JSON.stringify(page.rows, null, 2).length;
    expect(serialized).toBeLessThanOrEqual(effective);
    const nextRow = matched[page.count];
    expect(nextRow).toBeDefined();
    expect(serialized + JSON.stringify(nextRow, null, 2).length).toBeGreaterThan(effective);
    expect(page.rows[0]?.pad.length).toBe(400);
    expect(page.nextOffset).toBe(page.count);
  });

  test('single oversized row still ships whole', () => {
    const matched = rows(1, 9000).concat(rows(2, 10));
    const page = buildBudgetedPage(matched, { offset: 0, limit: 100, budget: 3000 });
    expect(page.count).toBe(1);
    expect(page.rows[0]?.pad.length).toBe(9000);
    expect(page.nextOffset).toBe(1);
  });

  test('pages cover the matched set exactly, once, in order', () => {
    const matched = rows(250, 120);
    const collected = pages(matched, 100, 15000);
    const flat = collected.flat();
    expect(flat.length).toBe(250);
    expect(flat.map((row) => row.name)).toEqual(matched.map((row) => row.name));
    expect(collected.length).toBeGreaterThan(2);
  });

  test('offset clamping: negative to 0, fractional to integer, beyond total to an empty last page', () => {
    const matched = rows(10, 4);
    expect(buildBudgetedPage(matched, { offset: -5, limit: 100, budget: 30000 }).offset).toBe(0);
    expect(buildBudgetedPage(matched, { offset: 3.7, limit: 100, budget: 30000 }).offset).toBe(3);
    const past = buildBudgetedPage(matched, { offset: 12, limit: 100, budget: 30000 });
    expect(past.offset).toBe(10);
    expect(past.count).toBe(0);
    expect(past.nextOffset).toBeUndefined();
  });

  test('nextOffset absent exactly when the page reaches total', () => {
    const matched = rows(20, 4);
    const first = buildBudgetedPage(matched, { offset: 0, limit: 20, budget: 30000 });
    expect(first.nextOffset).toBeUndefined();
    expect(first.count).toBe(20);
    const windowed = buildBudgetedPage(matched, { offset: 0, limit: 10, budget: 30000 });
    expect(windowed.nextOffset).toBe(10);
    const last = buildBudgetedPage(matched, { offset: 10, limit: 10, budget: 30000 });
    expect(last.nextOffset).toBeUndefined();
  });
});

describe('toolOutputBudget', () => {
  test('uses resolved per-agent toolOutput maxChars with global fallback', async () => {
    const { toolOutputBudget } = await import('./budgeted-page.ts');
    const { DEFAULT_TOOL_OUTPUT_MAX_CHARS } = await import('../../constants.ts');
    expect(toolOutputBudget(undefined)).toBe(DEFAULT_TOOL_OUTPUT_MAX_CHARS);
    expect(toolOutputBudget({ toolOutput: { maxChars: 4321 } })).toBe(4321);
    expect(toolOutputBudget({ toolOutput: { maxChars: 0 } })).toBe(DEFAULT_TOOL_OUTPUT_MAX_CHARS);
  });
});
