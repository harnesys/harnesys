import { parseThreadEventText, threadWakeView } from '@harnesys/studio-shared';
import type { ThreadQueueItem } from '@/shared/api';

const SEPARATOR = ' · ';
const DETAIL_SEPARATOR = ' — ';

export function queueItemPreview(item: ThreadQueueItem): string {
  const view = threadWakeView(item.text, item.origin);
  if (view === null || isUnparsedEventText(item.text)) {
    return item.text;
  }
  const label = [capitalized(view.kind), oneLine(view.source), oneLine(view.status)]
    .filter((part) => part.length > 0)
    .join(SEPARATOR);
  const detail = oneLine(view.title) || firstBodyLine(view.body);
  return detail.length > 0 ? `${label}${DETAIL_SEPARATOR}${detail}` : label;
}

function capitalized(text: string): string {
  return text.length === 0 ? text : text.charAt(0).toUpperCase() + text.slice(1);
}

function isUnparsedEventText(text: string): boolean {
  return text.trimStart().startsWith('<event') && parseThreadEventText(text) === null;
}

function firstBodyLine(body: string): string {
  for (const line of body.split('\n')) {
    const text = oneLine(line);
    if (text.length > 0) {
      return text;
    }
  }
  return '';
}

function oneLine(text: string): string {
  return text.trim().replace(/\s+/g, ' ');
}
