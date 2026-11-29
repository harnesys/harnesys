import { Inject, Injectable, Logger } from '@harnesys/brix';
import { z } from 'zod';
import type {
  HostEventEnvelope,
  HostEventHandler,
  HostEventSubscription,
} from '../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import { EventCatalogPort } from '../../domain/events/event-catalog.port.ts';
import { matchesEventPattern } from '../../domain/events/event-name.ts';
import { hostEventDefinition } from '../../domain/events/host-event-catalog.ts';

const ADDON_EVENT_VERSION = 1;

const addonEventPayload = z.record(z.string(), z.unknown());

interface BusSubscription {
  patterns: readonly string[];
  handler: HostEventHandler;
  closed: boolean;
}

@Injectable()
export class InProcessEventBus extends EventBusPort {
  private readonly logger: Logger;
  private readonly subscriptions = new Map<string, Set<BusSubscription>>();

  constructor(
    @Inject(Logger) logger: Logger,
    @Inject(EventCatalogPort) private readonly catalog?: EventCatalogPort,
  ) {
    super();
    this.logger = logger.child('host-events');
  }

  override publish(orgId: string, name: string, payload: unknown): void {
    const definition = hostEventDefinition(name);
    if (!definition && !this.catalog?.accepts(orgId, name)) {
      this.logger.warn({ event: name, orgId }, 'dropped event outside the host event catalog');
      return;
    }
    const parsed = (definition?.payload ?? addonEventPayload).safeParse(payload);
    if (!parsed.success) {
      this.logger.warn({ event: name, orgId }, 'dropped host event with invalid payload');
      return;
    }
    const envelope: HostEventEnvelope = {
      name,
      version: definition?.version ?? ADDON_EVENT_VERSION,
      orgId,
      occurredAt: new Date().toISOString(),
      payload: parsed.data,
    };
    let index = 0;
    for (const subscription of this.subscriptions.get(orgId) ?? []) {
      if (!subscription.closed && matches(subscription.patterns, name)) {
        try {
          subscription.handler(envelope);
        } catch (error) {
          this.logger.warn(
            { err: error, event: name, orgId, subscriber: index },
            'event subscriber failed',
          );
        }
        index += 1;
      }
    }
  }

  override subscribe(
    orgId: string,
    patterns: readonly string[],
    handler: HostEventHandler,
  ): HostEventSubscription {
    const subscription: BusSubscription = { patterns: [...patterns], handler, closed: false };
    const set = this.subscriptions.get(orgId) ?? new Set<BusSubscription>();
    set.add(subscription);
    this.subscriptions.set(orgId, set);
    return {
      close: () => {
        subscription.closed = true;
        set.delete(subscription);
      },
    };
  }
}

function matches(patterns: readonly string[], name: string): boolean {
  return patterns.some((pattern) => matchesEventPattern(pattern, name));
}
