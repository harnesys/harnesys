import type { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';

export function emitInstanceChanged(
  events: AutomationEventsPort,
  orgId: string,
  addonId: string,
  triggerId: string,
  action: 'changed' | 'removed',
): void {
  events.publish(orgId, { kind: `${addonId}.${triggerId}`, action });
}
