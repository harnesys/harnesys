import { Injectable } from '@harnesys/brix';
import { EventDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import type { FamilyModule, HandlerSpec } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';
import { DynamicEventCatalogPort } from '../../../../domain/events/dynamic-event-catalog.port.ts';

type EventSchema = z.infer<typeof EventDescriptorSchema>;

const HANDLERS: readonly HandlerSpec[] = [];

@Injectable()
export class EventFamilyModule implements FamilyModule<EventSchema> {
  readonly family = 'event';
  readonly versions = [1] as const;
  readonly handlers = HANDLERS;
  readonly permissions: readonly string[] = [];

  constructor(private readonly catalog: DynamicEventCatalogPort) {}

  schema(_v: number): z.ZodType<EventSchema> {
    return EventDescriptorSchema as z.ZodType<EventSchema>;
  }

  register(owner: OwnerKey, d: EventSchema): Disposable {
    const name = `${owner.addonId}.${d.name}`;
    this.catalog.add(name);
    return {
      dispose: () => {
        this.catalog.remove(name);
      },
    };
  }
}
