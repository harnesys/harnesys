import { Injectable } from '@harnesys/brix';
import { EventDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import type { FamilyModule, HandlerSpec } from '../../../../domain/addons/family-module.ts';
import type { Disposable, OwnerKey } from '../../../../domain/addons/owner.ts';

type EventSchema = z.infer<typeof EventDescriptorSchema>;

const HANDLERS: readonly HandlerSpec[] = [];

@Injectable()
export class EventFamilyModule implements FamilyModule<EventSchema> {
  readonly family = 'event';
  readonly versions = [1] as const;
  readonly handlers = HANDLERS;
  readonly permissions: readonly string[] = [];

  schema(_v: number): z.ZodType<EventSchema> {
    return EventDescriptorSchema as z.ZodType<EventSchema>;
  }

  register(_owner: OwnerKey, _d: EventSchema): Disposable {
    return {
      dispose: () => {},
    };
  }
}
