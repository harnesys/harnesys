import type { ActorPresence } from '@harnesys/contracts';
import { relativeTimeText } from '@/shared/lib/relative-time';

export function actorPresenceText(
  presence: ActorPresence,
  lastSeenAt: string | null,
  now = Date.now(),
): string {
  if (presence === 'online') {
    return lastSeenAt !== null ? `Online since ${relativeTimeText(lastSeenAt, now)}` : 'Online now';
  }
  if (presence === 'away') {
    return 'Away';
  }
  if (lastSeenAt !== null) {
    return `Last seen ${relativeTimeText(lastSeenAt, now)}`;
  }
  if (presence === 'offline') {
    return 'Never seen';
  }
  return 'Presence unavailable';
}
