import { Injectable } from '@harnesys/brix';
import { AutomationActivityPort } from '../../domain/automations/automation-activity.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';

interface ActiveAutomation {
  count: number;
  kind: string;
}

function keyOf(orgId: string, instanceId: string): string {
  return `${orgId}\u0000${instanceId}`;
}

@Injectable()
export class AutomationActivityAdapter extends AutomationActivityPort {
  private readonly active = new Map<string, ActiveAutomation>();

  constructor(private readonly events: AutomationEventsPort) {
    super();
  }

  override begin(orgId: string, instanceId: string, kind: string): void {
    const key = keyOf(orgId, instanceId);
    const current = this.active.get(key);
    if (current !== undefined) {
      this.active.set(key, { ...current, count: current.count + 1 });
      return;
    }
    this.active.set(key, { count: 1, kind });
    this.events.publish(orgId, { kind, action: 'changed' });
  }

  override end(orgId: string, instanceId: string): void {
    const key = keyOf(orgId, instanceId);
    const current = this.active.get(key);
    if (current === undefined) {
      return;
    }
    if (current.count > 1) {
      this.active.set(key, { ...current, count: current.count - 1 });
      return;
    }
    this.active.delete(key);
    this.events.publish(orgId, { kind: current.kind, action: 'changed' });
  }

  override isRunning(orgId: string, instanceId: string): boolean {
    return this.active.has(keyOf(orgId, instanceId));
  }
}
