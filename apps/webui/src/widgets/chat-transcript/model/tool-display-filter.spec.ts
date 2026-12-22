import { describe, expect, test } from 'bun:test';
import type { FeedItem } from '@/entities/session';
import { filterHiddenToolItems } from './tool-display-filter';

function toolItem(...names: string[]): FeedItem {
  return {
    type: 'group',
    key: 'group',
    chunks: [
      {
        key: 'tools',
        type: 'tools',
        pairs: names.map((name) => ({
          call: { type: 'tool', phase: 'requested', name },
        })) as never,
      },
    ],
  };
}

describe('filterHiddenToolItems', () => {
  test('removes hidden tools and empty groups', () => {
    const items = [toolItem('grep', 'read_file'), toolItem('shell')];
    const visible = filterHiddenToolItems(items, { grep: 'hidden', shell: 'hidden' });
    expect(visible).toHaveLength(1);
    const group = visible[0];
    expect(group?.type).toBe('group');
    if (group?.type === 'group') {
      expect(group.chunks[0]?.type).toBe('tools');
      if (group.chunks[0]?.type === 'tools') {
        expect(group.chunks[0].pairs.map((pair) => pair.call.name)).toEqual(['read_file']);
      }
    }
  });

  test('keeps preview and more tools', () => {
    const visible = filterHiddenToolItems([toolItem('grep', 'shell')], {
      grep: 'preview',
      shell: 'more',
    });
    expect(visible).toHaveLength(1);
  });
});
