import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { DynamicEventDefinition } from '../../domain/events/dynamic-event-catalog.port.ts';
import { DynamicEventCatalogPort } from '../../domain/events/dynamic-event-catalog.port.ts';
import type {
  HostEventEnvelope,
  HostEventHandler,
  HostEventSubscription,
} from '../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../domain/events/event-bus.port.ts';
import type { HostEventDefinition } from '../../domain/events/host-event-catalog.ts';
import { hostEventDefinition } from '../../domain/events/host-event-catalog.ts';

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
    @Inject(DynamicEventCatalogPort) private readonly dynamicCatalog?: DynamicEventCatalogPort,
  ) {
    super();
    this.logger = logger.child('host-events');
  }

  override publish(orgId: string, name: string, payload: unknown): void {
    const definition = this.resolveDefinition(name);
    if (!definition) {
      this.logger.warn({ event: name, orgId }, 'dropped event outside the host event catalog');
      return;
    }
    const parsed = definition.payload.safeParse(payload);
    if (!parsed.success) {
      this.logger.warn({ event: name, orgId }, 'dropped host event with invalid payload');
      return;
    }
    const envelope: HostEventEnvelope = {
      name,
      version: definition.version,
      orgId,
      occurredAt: new Date().toISOString(),
      payload: parsed.data,
    };
    let index = 0;
    for (const subscription of this.subscriptions.get(orgId) ?? []) {
      if (!subscription.closed && matchesPattern(subscription.patterns, name)) {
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

  private resolveDefinition(
    name: string,
  ): HostEventDefinition | DynamicEventDefinition | undefined {
    return hostEventDefinition(name) ?? this.dynamicCatalog?.definition(name);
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

function matchesPattern(patterns: readonly string[], name: string): boolean {
  return patterns.some((pattern) => {
    if (pattern === name) {
      return true;
    }
    return pattern.endsWith('.*') && name.startsWith(pattern.slice(0, -1));
  });
}
