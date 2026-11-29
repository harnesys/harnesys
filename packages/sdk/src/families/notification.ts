import { z } from 'zod';
import { HexColorSchema, LucideIconNameSchema } from '../manifest/branding.ts';
import type { L10n } from '../manifest/l10n.ts';
import { L10nSchema } from '../manifest/l10n.ts';
import type { FieldSpec } from './field-spec.ts';
import { FieldSpecSchema } from './field-spec.ts';

export const NOTIFICATION_SCHEMA_VERSION = 1;

export interface NotificationDescriptor {
  kind: string;
  title: L10n;
  description?: L10n;
  icon?: string;
  color?: string;
  configFields: FieldSpec[];
  connection?: string;
}

export const NotificationDescriptorSchema: z.ZodType<NotificationDescriptor> = z.object({
  kind: z.string().regex(/^[a-z][a-z0-9-]*$/, 'channel kind must match ^[a-z][a-z0-9-]*$'),
  title: L10nSchema,
  description: L10nSchema.optional(),
  icon: LucideIconNameSchema.optional(),
  color: HexColorSchema.optional(),
  configFields: z.array(FieldSpecSchema),
  connection: z.string().min(1).optional(),
});

export const notificationFamily = {
  family: 'notification',
  versions: [NOTIFICATION_SCHEMA_VERSION],
  schema: (v: number): z.ZodType => {
    if (v !== NOTIFICATION_SCHEMA_VERSION) {
      throw new Error(`notification descriptor schema version ${v} is not supported`);
    }
    return NotificationDescriptorSchema;
  },
};
