import { describe, expect, test } from 'bun:test';
import { isTopLevelAgent, topLevelAgents } from './agent';

describe('agent level helpers', () => {
  test('keeps only top-level agents', () => {
    const top = { id: 'top', parentId: null };
    const own = { id: 'sub', parentId: 'top' };
    expect(isTopLevelAgent(top)).toBe(true);
    expect(isTopLevelAgent(own)).toBe(false);
    expect(topLevelAgents([top, own])).toEqual([top]);
  });

  test('treats records without parentId as top-level', () => {
    expect(topLevelAgents([{ id: 'a' }, { id: 'b', parentId: 'a' }])).toEqual([{ id: 'a' }]);
  });
});
