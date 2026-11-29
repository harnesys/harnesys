import { Injectable } from '@harnesys/brix';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import type { FamilyModule, HandlerSpec } from '../../../../domain/addons/family-module.ts';
import { handlerSpec } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';
import type {
  AddonCallOptions,
  TriggerStopReason,
} from '../../../../domain/addons/ports/addon-call.port.ts';
import { AddonCallPort } from '../../../../domain/addons/ports/addon-call.port.ts';
import { InstanceSupervisorPort } from '../../../../domain/addons/ports/instance-supervisor.port.ts';
import { AddonTriggerCatalogContributor, type TriggerSchema } from './trigger.contributor.ts';

export type { KindEntry, TriggerSchema } from './trigger.contributor.ts';
export { AddonTriggerCatalogContributor, globalTriggerKind } from './trigger.contributor.ts';

const HANDLERS: readonly HandlerSpec[] = [
  handlerSpec('trigger.start'),
  handlerSpec('trigger.stop'),
];
const ACTION_HANDLER = handlerSpec('trigger.action');

const TRIGGER_CALL_TIMEOUT_MS = 15_000;

export interface TriggerInstanceStartInput {
  orgId: string;
  addonId: string;
  instanceId: string;
  kind: string;
  label?: string;
  config: Record<string, unknown>;
  target?: unknown;
  instructions?: string;
}

@Injectable()
export class TriggerFamilyModule implements FamilyModule<TriggerSchema> {
  readonly family = 'trigger';
  readonly versions = [1] as const;
  readonly handlers = HANDLERS;
  readonly permissions: readonly string[] = [];

  handlersFor(descriptor: TriggerSchema): readonly HandlerSpec[] {
    return descriptor.actions !== undefined && descriptor.actions.length > 0
      ? [...HANDLERS, ACTION_HANDLER]
      : HANDLERS;
  }

  constructor(
    readonly contributor: AddonTriggerCatalogContributor,
    private readonly calls: AddonCallPort,
    private readonly supervisor: InstanceSupervisorPort,
  ) {}

  schema(_v: number): z.ZodType<TriggerSchema> {
    return TriggerDescriptorSchema as z.ZodType<TriggerSchema>;
  }

  register(owner: OwnerKey, d: TriggerSchema): Disposable {
    this.contributor.add(owner, d);
    return {
      dispose: () => {
        this.contributor.removeOwner(owner);
      },
    };
  }

  async startInstance(input: TriggerInstanceStartInput, opts?: AddonCallOptions): Promise<void> {
    const { orgId, addonId, instanceId, kind, label, config, target, instructions } = input;
    await this.supervisor.ensureRunning(orgId, addonId, `trigger-instance:${instanceId}`);
    await this.calls.triggerStart(
      orgId,
      addonId,
      {
        instanceId,
        kind,
        config,
        target,
        ...(label === undefined ? {} : { label }),
        ...(instructions === undefined ? {} : { instructions }),
      },
      opts ?? { timeoutMs: TRIGGER_CALL_TIMEOUT_MS },
    );
  }

  async stopInstance(
    orgId: string,
    addonId: string,
    instanceId: string,
    reason?: TriggerStopReason,
    opts?: AddonCallOptions,
  ): Promise<void> {
    await this.calls.triggerStop(
      orgId,
      addonId,
      { instanceId, ...(reason === undefined ? {} : { reason }) },
      opts ?? { timeoutMs: TRIGGER_CALL_TIMEOUT_MS },
    );
  }
}
