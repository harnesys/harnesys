import { z } from 'zod';
import type { L10n } from '../manifest/l10n.ts';
import { L10nSchema } from '../manifest/l10n.ts';

export const EVENT_SCHEMA_VERSION = 1;

export interface EventDedup {
  fields?: string[];
  byOccurrence?: boolean;
}

export const EventDedupSchema = z.object({
  fields: z.array(z.string()).default([]),
  byOccurrence: z.boolean().optional(),
});

export interface EventDescriptor {
  domain: string;
  name: string;
  title?: L10n;
  description?: L10n;
  dedup?: EventDedup;
}

export const EventDescriptorSchema = z.object({
  domain: z.string().regex(/^[a-z][a-z0-9-]*$/, 'event domain must match ^[a-z][a-z0-9-]*$'),
  name: z.string().regex(/^[a-z][a-z0-9-]*$/, 'event name must match ^[a-z][a-z0-9-]*$'),
  title: L10nSchema.optional(),
  description: L10nSchema.optional(),
  dedup: EventDedupSchema.optional(),
});

export const eventFamily = {
  family: 'event',
  versions: [EVENT_SCHEMA_VERSION],
  schema: (v: number): z.ZodType => {
    if (v !== EVENT_SCHEMA_VERSION) {
      throw new Error(`event descriptor schema version ${v} is not supported`);
    }
    return EventDescriptorSchema;
  },
};
