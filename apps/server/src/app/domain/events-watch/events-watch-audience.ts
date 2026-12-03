export type EventsWatchAudience = { kind: 'org' } | { kind: 'actors'; actorIds: readonly string[] };

export const ORG_AUDIENCE: EventsWatchAudience = { kind: 'org' };

const SENSITIVE_TOPICS = new Set([
  'notifications',
  'approval',
  'thread-events',
  'thread-log-changed',
  'thread-files-changed',
  'thread-error',
]);

export function isSensitiveWatchTopic(topic: string): boolean {
  return (
    SENSITIVE_TOPICS.has(topic) ||
    topic.startsWith('notification.') ||
    topic.startsWith('approval.')
  );
}

export function audienceIncludes(audience: EventsWatchAudience, actorId: string | null): boolean {
  if (audience.kind === 'org') {
    return true;
  }
  return actorId !== null && audience.actorIds.includes(actorId);
}
