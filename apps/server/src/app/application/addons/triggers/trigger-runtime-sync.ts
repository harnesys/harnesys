import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { JsonObject } from '@harnesys/sdk';
import { PLATFORM_TRIGGER_OWNER } from '../../../domain/addons/platform-trigger.ts';
import type { TriggerStopReason } from '../../../domain/addons/ports/addon-call.port.ts';
import { AddonCallPort } from '../../../domain/addons/ports/addon-call.port.ts';
import type { TriggerInstanceRow } from '../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { configOf, targetOf } from './trigger-instance-json.ts';

@Injectable()
export class TriggerRuntimeSync {
  private readonly logger: Logger;

  constructor(
    private readonly calls: AddonCallPort,
    @Inject(Logger) logger: Logger,
  ) {
    this.logger = logger.child('addons-trigger-instances');
  }

  async start(instance: TriggerInstanceRow): Promise<void> {
    if (instance.addonId === PLATFORM_TRIGGER_OWNER) {
      return;
    }
    await this.calls.triggerStart(instance.orgId, instance.addonId, {
      instanceId: instance.id,
      kind: instance.triggerId,
      label: instance.label,
      config: configOf(instance) as JsonObject,
      target: targetOf(instance),
      instructions: instance.instructions,
    });
  }

  async stop(
    instanceId: string,
    orgId: string,
    addonId: string,
    reason: TriggerStopReason,
  ): Promise<void> {
    if (addonId === PLATFORM_TRIGGER_OWNER) {
      return;
    }
    try {
      await this.calls.triggerStop(orgId, addonId, { instanceId, reason });
    } catch (error) {
      this.logger.warn({ orgId, addonId, instanceId, error: String(error) }, 'trigger stop failed');
    }
  }
}
