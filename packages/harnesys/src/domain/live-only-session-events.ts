import type { SessionEvent } from '../ports/session-events.ts';

export const LIVE_ONLY_SESSION_EVENT_TYPES = ['text-delta', 'reasoning-delta'] as const;

export function isLiveOnlySessionEvent(event: SessionEvent): boolean {
  return LIVE_ONLY_SESSION_EVENT_TYPES.some((type) => type === event.type);
}
