import { describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import { cachedUnreadThreadIds, patchCachedThreadRead } from './mark-thread-read';

describe('mark thread read cache helpers', () => {
  test('collects unread workflow threads from desk thread query caches', () => {
    const client = new QueryClient();
    client.setQueryData(
      ['desk', 'threads', 'org-1', 'workflow-threads'],
      [
        { id: 'workflow-1', kind: 'workflow', unread: true },
        { id: 'workflow-2', kind: 'workflow', unread: false },
      ],
    );
    expect(cachedUnreadThreadIds(client, 'org-1')).toEqual(['workflow-1']);
    patchCachedThreadRead(client, 'workflow-1');
    expect(cachedUnreadThreadIds(client, 'org-1')).toEqual([]);
  });
});
