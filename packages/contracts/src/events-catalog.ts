import { z } from 'zod';
import { PLATFORM_TRIGGER_OWNER } from './platform-trigger.ts';

export const EventCatalogDedupSchema = z.object({
  fields: z.array(z.string()).optional(),
  byOccurrence: z.boolean().optional(),
});
export type EventCatalogDedup = z.infer<typeof EventCatalogDedupSchema>;

export const EventCatalogSourceSchema = z.union([
  z.literal(PLATFORM_TRIGGER_OWNER),
  z.object({ addonId: z.string().min(1), available: z.boolean() }),
]);
export type EventCatalogSource = z.infer<typeof EventCatalogSourceSchema>;

export const EventCatalogEntrySchema = z.object({
  name: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  source: EventCatalogSourceSchema,
  dedup: EventCatalogDedupSchema.optional(),
  payload: z.record(z.string(), z.unknown()).optional(),
});
export type EventCatalogEntry = z.infer<typeof EventCatalogEntrySchema>;

export const EventCatalogListResponseSchema = z.object({
  items: z.array(EventCatalogEntrySchema),
});
export type EventCatalogListResponse = z.infer<typeof EventCatalogListResponseSchema>;
