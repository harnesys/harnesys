import { Injectable } from '@harnesys/brix';
import type { TriggerInstanceRow } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationEventsPort } from '../../domain/automations/automation-events.port.ts';
import { triggerInstanceThreadId } from './trigger-thread-binding.ts';

@Injectable()
export class ThreadAutomationService {
  constructor(
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly events: AutomationEventsPort,
  ) {}

  async activeForThread(orgId: string, threadId: string): Promise<TriggerInstanceRow[]> {
    return (await this.triggers.list(orgId)).filter(
      (instance) => instance.enabled && triggerInstanceThreadId(instance) === threadId,
    );
  }

  async pauseForRemovedThreads(orgId: string, threadIds: readonly string[]): Promise<void> {
    const targets = new Set(threadIds);
    for (const instance of await this.triggers.list(orgId)) {
      if (!instance.enabled || !targets.has(triggerInstanceThreadId(instance) ?? '')) {
        continue;
      }
      await this.triggers.update(orgId, instance.id, { enabled: false });
      this.events.publish(orgId, {
        kind: `${instance.addonId}.${instance.triggerId}`,
        action: 'changed',
      });
    }
  }
}
