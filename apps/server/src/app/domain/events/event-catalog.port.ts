import type { EventDedup } from '@harnesys/sdk';

export type EventCatalogSource = 'platform' | { addonId: string; available: boolean };

export interface EventCatalogEntry {
  name: string;
  title?: string;
  description?: string;
  source: EventCatalogSource;
  dedup?: EventDedup;
  payload?: Record<string, unknown>;
}

export abstract class EventCatalogPort {
  abstract list(orgId: string): Promise<EventCatalogEntry[]>;

  abstract accepts(orgId: string, name: string): boolean;
}
