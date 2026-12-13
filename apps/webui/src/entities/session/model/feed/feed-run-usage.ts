import { isMemoryUsagePurpose } from '@harnesys/contracts';
import type { SessionEvent } from '@harnesys/studio-shared';
import { activityProcess, flushActivity } from './feed-run-activity';
import type { ReasoningEvent } from './feed-run-drafts';
import { pushSegment, type RunDraft, type UsageEvent } from './feed-run-drafts';

export function appendUsageReasoning(run: RunDraft, usage: UsageEvent): boolean {
  if (isMemoryUsagePurpose(usage.purpose)) {
    return false;
  }
  const text = usage.reasoning ?? '';
  const live = run.liveReasoningText;
  const tail = run.liveReasoningTail;
  run.liveReasoningText = '';
  run.liveReasoningTail = null;
  if (text === '') {
    run.lastUsageReasoningText = null;
    return false;
  }
  if (run.lastUsageReasoningText === text) {
    return true;
  }
  run.lastUsageReasoningText = text;
  if (live === text || live.startsWith(text)) {
    return true;
  }
  if (tail && text.startsWith(live)) {
    tail.reasoning = [
      ...(tail.reasoning ?? []),
      { type: 'reasoning-delta', text: text.slice(live.length) } as ReasoningEvent,
    ];
    tail.dirty = true;
    return true;
  }
  activityProcess(run, { type: 'reasoning-delta', text } as SessionEvent);
  run.liveReasoningText = '';
  run.liveReasoningTail = null;
  return true;
}

function lastTextSegment(run: RunDraft, liveOnly: boolean) {
  for (let index = run.segments.length - 1; index >= 0; index -= 1) {
    const segment = run.segments[index];
    if (segment?.kind !== 'text' || segment.data.kind !== 'text') {
      continue;
    }
    if (liveOnly && segment.data.live !== true) {
      continue;
    }
    return segment;
  }
  return undefined;
}

export function appendUsageText(run: RunDraft, usage: UsageEvent): boolean {
  const text = isMemoryUsagePurpose(usage.purpose) ? '' : (usage.text ?? '');
  if (text === '') {
    return false;
  }
  const persisted = lastTextSegment(run, false);
  if (persisted?.data.kind === 'text' && persisted.data.text === text) {
    flushActivity(run);
    return true;
  }
  const live = lastTextSegment(run, true);
  if (
    live?.data.kind === 'text' &&
    (text.startsWith(live.data.text) || live.data.text.startsWith(text))
  ) {
    live.data = { ...live.data, text, live: false };
    flushActivity(run);
    return true;
  }
  flushActivity(run);
  pushSegment(run, { key: '', kind: 'text', id: undefined, text });
  return true;
}
