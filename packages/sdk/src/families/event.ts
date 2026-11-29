import { z } from 'zod';
import type { L10n } from '../manifest/l10n.ts';
import { L10nSchema } from '../manifest/l10n.ts';

export const EVENT_SCHEMA_VERSION = 1;

export interface EventDescriptor {
  name: string;
  title?: L10n;
  description?: L10n;
}

export const EventDescriptorSchema = z.object({
  name: z.string().regex(/^[a-z][a-z0-9_.-]*$/, 'event name must match ^[a-z][a-z0-9_.-]*$'),
  title: L10nSchema.optional(),
  description: L10nSchema.optional(),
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
