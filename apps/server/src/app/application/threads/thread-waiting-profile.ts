export function waitingForProfileIdFromEvents(events: unknown[]): string | undefined {
  for (let i = events.length - 1; i >= 0; i -= 1) {
    const event = events[i];
    if (!event || typeof event !== 'object') {
      continue;
    }
    const record = event as Record<string, unknown>;
    if (record.type === 'placement.decided' && typeof record.profileId === 'string') {
      if (typeof record.selectedNodeId !== 'string') {
        return record.profileId;
      }
    }
    if (record.type !== 'wait.started' || typeof record.prompt !== 'string') {
      continue;
    }
    const match = /^waiting for profile (.+)$/.exec(record.prompt);
    if (match?.[1]) {
      return match[1];
    }
  }
  return undefined;
}
