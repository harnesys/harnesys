import { Injectable } from '@harnesys/brix';
import {
  type NotificationDescriptor,
  NotificationDescriptorSchema,
  RESERVED_NOTIFICATION_CHANNEL_KINDS,
} from '@harnesys/sdk';
import type { z } from 'zod';
import { AddonException } from '../../../../domain/addons/errors.ts';
import type { FamilyModule, HandlerSpec } from '../../../../domain/addons/family-module.ts';
import { handlerSpec } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';

type NotificationSchema = {
  [K in keyof NotificationDescriptor]: NotificationDescriptor[K];
} & Record<string, unknown>;

export interface NotificationChannelEntry {
  owner: OwnerKey;
  descriptor: NotificationSchema;
}

const HANDLERS: readonly HandlerSpec[] = [handlerSpec('notification.deliver')];

@Injectable()
export class AddonNotificationChannelRegistry {
  private readonly entries = new Map<string, NotificationChannelEntry>();

  register(owner: OwnerKey, descriptor: NotificationSchema): void {
    if ((RESERVED_NOTIFICATION_CHANNEL_KINDS as readonly string[]).includes(descriptor.kind)) {
      throw new AddonException(
        'invalid_params',
        422,
        `channel kind ${descriptor.kind} is reserved for core notifications`,
      );
    }
    const key = `${owner.orgId}/${descriptor.kind}`;
    const existing = this.entries.get(key);
    if (existing !== undefined && existing.owner.addonId !== owner.addonId) {
      throw new AddonException(
        'invalid_params',
        422,
        `channel kind already registered by add-on ${existing.owner.addonId}`,
      );
    }
    this.entries.set(key, { owner, descriptor });
  }

  removeOwner(owner: OwnerKey): void {
    for (const [key, entry] of this.entries) {
      if (entry.owner.orgId === owner.orgId && entry.owner.addonId === owner.addonId) {
        this.entries.delete(key);
      }
    }
  }

  find(orgId: string, kind: string): NotificationChannelEntry | undefined {
    return this.entries.get(`${orgId}/${kind}`);
  }

  list(orgId: string): NotificationChannelEntry[] {
    return [...this.entries.values()].filter((entry) => entry.owner.orgId === orgId);
  }
}

@Injectable()
export class NotificationFamilyModule implements FamilyModule<NotificationSchema> {
  readonly family = 'notification';
  readonly versions = [1] as const;
  readonly handlers = HANDLERS;
  readonly permissions: readonly string[] = [];

  constructor(private readonly registry: AddonNotificationChannelRegistry) {}

  schema(_v: number): z.ZodType<NotificationSchema> {
    return NotificationDescriptorSchema as z.ZodType<NotificationSchema>;
  }

  register(owner: OwnerKey, d: NotificationSchema): Disposable {
    this.registry.register(owner, d);
    return {
      dispose: () => {
        this.registry.removeOwner(owner);
      },
    };
  }
}
