import { z } from 'zod';
import { HexColorSchema, LucideIconNameSchema } from '../manifest/branding.ts';
import type { L10n } from '../manifest/l10n.ts';
import { L10nSchema } from '../manifest/l10n.ts';
import type { FieldSpec, FieldType } from './field-spec.ts';
import { FieldSpecSchema } from './field-spec.ts';

export const NOTIFICATION_SCHEMA_VERSION = 1;

export const RESERVED_NOTIFICATION_CHANNEL_KINDS = ['inbox', 'web-push'] as const;

export const USER_DELIVERY_FIELD_TYPES = [
  'text',
  'url',
  'select',
  'number',
  'boolean',
] as const satisfies readonly FieldType[];

export type UserDeliveryFieldType = (typeof USER_DELIVERY_FIELD_TYPES)[number];

export function isUserDeliveryFieldType(type: FieldType): type is UserDeliveryFieldType {
  return (USER_DELIVERY_FIELD_TYPES as readonly string[]).includes(type);
}

export interface NotificationUserDeliveryDescriptor {
  configFields: FieldSpec[];
}

export interface NotificationDescriptor {
  kind: string;
  title: L10n;
  description?: L10n;
  icon?: string;
  color?: string;
  configFields: FieldSpec[];
  connection?: string;
  userDelivery?: NotificationUserDeliveryDescriptor;
}

export const NotificationUserDeliveryDescriptorSchema: z.ZodType<NotificationUserDeliveryDescriptor> =
  z.object({
    configFields: z.array(FieldSpecSchema).superRefine((fields, ctx) => {
      fields.forEach((field, index) => {
        if (!isUserDeliveryFieldType(field.type)) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'type'],
            message: `user delivery field "${field.key}" cannot use type "${field.type}"`,
          });
        }
        if (field.optionsFrom !== undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [index, 'optionsFrom'],
            message: `user delivery field "${field.key}" cannot use optionsFrom`,
          });
        }
      });
    }),
  });

export const NotificationDescriptorSchema: z.ZodType<NotificationDescriptor> = z.object({
  kind: z
    .string()
    .regex(/^[a-z][a-z0-9-]*$/, 'channel kind must match ^[a-z][a-z0-9-]*$')
    .refine(
      (kind) => !(RESERVED_NOTIFICATION_CHANNEL_KINDS as readonly string[]).includes(kind),
      'channel kind is reserved for core notifications',
    ),
  title: L10nSchema,
  description: L10nSchema.optional(),
  icon: LucideIconNameSchema.optional(),
  color: HexColorSchema.optional(),
  configFields: z.array(FieldSpecSchema),
  connection: z.string().min(1).optional(),
  userDelivery: NotificationUserDeliveryDescriptorSchema.optional(),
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
