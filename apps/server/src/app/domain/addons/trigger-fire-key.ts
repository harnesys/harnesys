const TRIGGER_FIRE_PREFIX = 'trigger-fire';

export function triggerFireClientEventId(instanceId: string, runKey: string): string {
  return `${TRIGGER_FIRE_PREFIX}:${instanceId}:${runKey}`;
}

/** Trigger instance id encoded in a trigger fire client event id, when present. */
export function triggerInstanceIdOfClientEventId(clientEventId: string | null): string | undefined {
  if (clientEventId === null || !clientEventId.startsWith(`${TRIGGER_FIRE_PREFIX}:`)) {
    return undefined;
  }
  const rest = clientEventId.slice(TRIGGER_FIRE_PREFIX.length + 1);
  const separator = rest.indexOf(':');
  if (separator <= 0) {
    return undefined;
  }
  return rest.slice(0, separator);
}
