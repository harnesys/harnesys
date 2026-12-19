import { describe, expect, test } from 'bun:test';
import { nextColumnPosition, statusKeyFromLabel, suggestColumnColor } from './board-column-draft';
import { BOARD_NODE_WIDTH } from './board-flow-routing';

describe('column draft helpers', () => {
  test('builds stable status keys from latin and cyrillic labels', () => {
    expect(statusKeyFromLabel('In Review', [])).toBe('in_review');
    expect(statusKeyFromLabel('В работе', [])).toBe('v_rabote');
    expect(statusKeyFromLabel('  QA / Ready  ', [])).toBe('qa_ready');
  });

  test('keeps generated keys valid and unique', () => {
    expect(statusKeyFromLabel('🚀', [])).toBe('column');
    expect(statusKeyFromLabel('A', [])).toBe('a_column');
    expect(statusKeyFromLabel('In Review', ['in_review'])).toBe('in_review_2');
    expect(statusKeyFromLabel('In Review', ['in_review', 'in_review_2'])).toBe('in_review_3');
    expect(statusKeyFromLabel('a'.repeat(80), []).length).toBeLessThanOrEqual(39);
  });

  test('suggests an unused column color and cycles once the palette is exhausted', () => {
    expect(suggestColumnColor([])).toBe('#94a3b8');
    expect(suggestColumnColor([{ color: '#94a3b8' }])).toBe('#60a5fa');
    expect(suggestColumnColor([{ color: '#94A3B8' }])).toBe('#60a5fa');
    const colors = ['#94a3b8', '#60a5fa', '#818cf8', '#facc15', '#34d399', '#f472b6', '#fb923c'];
    expect(suggestColumnColor(colors.map((color) => ({ color })))).toBe('#94a3b8');
  });

  test('places a new column to the right of every existing node', () => {
    const nodes = [
      { id: 'backlog', position: { x: 40, y: 220 } },
      { id: 'todo', position: { x: 400, y: 80 } },
    ];
    expect(nextColumnPosition(nodes, 'backlog')).toEqual({
      x: 400 + BOARD_NODE_WIDTH + 96,
      y: 220,
    });
    expect(nextColumnPosition(nodes)).toEqual({
      x: 400 + BOARD_NODE_WIDTH + 96,
      y: 80,
    });
    expect(nextColumnPosition([])).toEqual({ x: 80, y: 80 });
  });
});
