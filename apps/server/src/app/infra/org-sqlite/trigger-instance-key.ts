const INSTANCE_KEY_SEPARATOR = '/';

export function triggerInstanceKey(orgId: string, instanceId: string): string {
  const prefix = `${orgId}${INSTANCE_KEY_SEPARATOR}`;
  return instanceId.startsWith(prefix) ? instanceId : `${prefix}${instanceId}`;
}

export function orgIdOfTriggerInstanceKey(instanceId: string): string | null {
  const separator = instanceId.indexOf(INSTANCE_KEY_SEPARATOR);
  return separator > 0 ? instanceId.slice(0, separator) : null;
}
