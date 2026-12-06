import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationEventsPort } from '../../../domain/automations/automation-events.port.ts';
import { emitInstanceChanged } from './trigger-instance-events.ts';
import { TriggerRuntimeSync } from './trigger-runtime-sync.ts';

const STOP_DEFER_MS = 0;

@Injectable()
export class TriggerOnceService {
  private readonly logger: Logger;

  constructor(
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly runtime: TriggerRuntimeSync,
    private readonly automationEvents: AutomationEventsPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addons-trigger-once');
  }

  async claim(instance: TriggerInstanceRow): Promise<boolean> {
    const archivedAt = new Date().toISOString();
    if (!(await this.triggers.claimOnce(instance.orgId, instance.id, archivedAt))) {
      return false;
    }
    emitInstanceChanged(
      this.automationEvents,
      instance.orgId,
      instance.addonId,
      instance.triggerId,
      'changed',
    );
    setTimeout(() => {
      void this.stopWhenArchived(instance);
    }, STOP_DEFER_MS);
    return true;
  }

  private async stopWhenArchived(instance: TriggerInstanceRow): Promise<void> {
    try {
      const current = await this.triggers.find(instance.orgId, instance.id);
      if (current === null || current.archivedAt === null) {
        return;
      }
      await this.runtime.stop(instance.id, instance.orgId, instance.addonId, 'paused');
    } catch (error) {
      this.logger.warn(
        { orgId: instance.orgId, instanceId: instance.id, error: String(error) },
        'one-shot trigger stop failed',
      );
    }
  }
}
