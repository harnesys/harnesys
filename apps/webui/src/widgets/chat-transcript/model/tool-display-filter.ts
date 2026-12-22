import type { FeedItem, GroupFeedChunk } from '@/entities/session';
import { type ToolDisplayRules, toolDisplayModeOf } from '@/shared/lib/tool-display';

export function filterHiddenToolItems(items: FeedItem[], rules: ToolDisplayRules): FeedItem[] {
  const visible: FeedItem[] = [];
  for (const item of items) {
    if (item.type === 'chunk') {
      visible.push(item);
      continue;
    }
    const chunks: GroupFeedChunk[] = [];
    for (const chunk of item.chunks) {
      if (chunk.type !== 'tools') {
        chunks.push(chunk);
        continue;
      }
      const pairs = chunk.pairs.filter(
        (pair) => toolDisplayModeOf(rules, pair.call.name) !== 'hidden',
      );
      if (pairs.length > 0) {
        chunks.push({ ...chunk, pairs });
      }
    }
    if (chunks.length > 0) {
      visible.push({ ...item, chunks });
    }
  }
  return visible;
}
