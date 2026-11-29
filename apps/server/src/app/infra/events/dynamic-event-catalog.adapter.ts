import { Injectable } from '@harnesys/brix';
import { z } from 'zod';
import type { DynamicEventDefinition } from '../../domain/events/dynamic-event-catalog.port.ts';
import { DynamicEventCatalogPort } from '../../domain/events/dynamic-event-catalog.port.ts';

const DYNAMIC_EVENT_VERSION = 1;

const dynamicEventPayload = z.record(z.string(), z.unknown());

@Injectable()
export class InMemoryDynamicEventCatalog extends DynamicEventCatalogPort {
  private readonly registrations = new Map<string, number>();

  override add(name: string): void {
    this.registrations.set(name, (this.registrations.get(name) ?? 0) + 1);
  }

  override remove(name: string): void {
    const count = this.registrations.get(name);
    if (count === undefined) {
      return;
    }
    if (count <= 1) {
      this.registrations.delete(name);
      return;
    }
    this.registrations.set(name, count - 1);
  }

  override definition(name: string): DynamicEventDefinition | undefined {
    if (!this.registrations.has(name)) {
      return undefined;
    }
    return { version: DYNAMIC_EVENT_VERSION, payload: dynamicEventPayload };
  }
}
