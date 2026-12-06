import type { SessionEvent } from 'harnesys';

type ToolEvent = SessionEvent & { type: 'tool' };

function withoutToolMessage(event: ToolEvent): ToolEvent {
  if (event.message === undefined) {
    return event;
  }
  const stripped = { ...event };
  delete stripped.message;
  return stripped;
}

export function trimThreadHistoryEvents(events: unknown[]): unknown[] {
  const typed = events as SessionEvent[];
  let lastStats = -1;
  for (let index = typed.length - 1; index >= 0; index -= 1) {
    if (typed[index]?.type === 'model.stats') {
      lastStats = index;
      break;
    }
  }
  const out: SessionEvent[] = [];
  for (let index = 0; index < typed.length; index += 1) {
    const event = typed[index];
    if (!event) {
      continue;
    }
    if (event.type === 'model.stats' && index !== lastStats) {
      continue;
    }
    out.push(event.type === 'tool' ? withoutToolMessage(event as ToolEvent) : event);
  }
  return out;
}
