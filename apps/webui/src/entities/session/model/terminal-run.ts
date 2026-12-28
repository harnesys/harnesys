import type { SessionEvent } from '@harnesys/studio-shared';
import { TERMINAL_EVENT_TYPES } from './session-types';

export function hasTerminalRunEvent(events: readonly SessionEvent[], runId: string): boolean {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.runId !== runId) {
      continue;
    }
    if (TERMINAL_EVENT_TYPES.has(event.type)) {
      return true;
    }
  }
  return false;
}
