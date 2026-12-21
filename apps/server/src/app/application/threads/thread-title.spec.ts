import { describe, expect, test } from 'bun:test';
import { hiddenPromptBlock } from '@harnesys/studio-shared';
import { applyDerivedThreadTitle } from './thread-title';

function fakeThreads(updates: string[]) {
  return {
    updateTitle: async (_orgId: string, _threadId: string, title: string) => {
      updates.push(title);
      return null;
    },
  } as never;
}

describe('applyDerivedThreadTitle', () => {
  test('ignores hidden prompt blocks when deriving a chat title', async () => {
    const updates: string[] = [];
    const result = await applyDerivedThreadTitle({
      threads: fakeThreads(updates),
      orgId: 'org-1',
      thread: { id: 'thread-1', kind: 'chat', title: 'New chat' },
      text: hiddenPromptBlock('Tell me a short funny joke'),
    });
    expect(result).toBeNull();
    expect(updates).toEqual([]);
  });

  test('still derives a title from visible text', async () => {
    const updates: string[] = [];
    await applyDerivedThreadTitle({
      threads: fakeThreads(updates),
      orgId: 'org-1',
      thread: { id: 'thread-1', kind: 'chat', title: 'New chat' },
      text: 'Fix the login button',
    });
    expect(updates).toEqual(['Fix the login button']);
  });
});
