import type { MachineOrgEntry } from '@harnesys/contracts';
import type { TriggerSource } from '@harnesys/sdk';
import type { FireTriggerInput } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';
import type {
  ContributionChangeHandler,
  ContributionChangeKind,
  ContributionRecord,
} from '../../../../domain/addons/ports/contribution-registry.port.ts';
import { ContributionRegistryPort } from '../../../../domain/addons/ports/contribution-registry.port.ts';
import type { TriggerInstanceRow } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import type { AutomationChangedListener } from '../../../../domain/automations/automation-events.port.ts';
import { AutomationEventsPort } from '../../../../domain/automations/automation-events.port.ts';
import type {
  HostEventEnvelope,
  HostEventSubscription,
} from '../../../../domain/events/event-bus.port.ts';
import { EventBusPort } from '../../../../domain/events/event-bus.port.ts';
import type { EventCatalogEntry } from '../../../../domain/events/event-catalog.port.ts';
import { EventCatalogPort } from '../../../../domain/events/event-catalog.port.ts';
import { matchesEventPattern } from '../../../../domain/events/event-name.ts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { SourceWatchGatePort } from '../../../../domain/source/source-watch-gate.port.ts';
import { FakeAutomationActivity, FakeLogger } from '../testing/fakes.ts';
import {
  FakeBindingRepository,
  FakeOrgAddonRepository,
  FakeTriggerInstanceRepository,
} from '../testing/repo-fakes.ts';
import { FakePackageCatalog } from '../testing/run-fakes.ts';
import { EventSubscriptionFirePort } from './event-fire.port.ts';
import { EventTriggerEngine } from './event-trigger.engine.ts';
import { AddonTriggerCatalogContributor, type TriggerSchema } from './trigger.contributor.ts';

export const ORG = 'org-1';

export class SpyBus extends EventBusPort {
  readonly subs = new Map<string, { closed: boolean; handler: (e: HostEventEnvelope) => void }>();
  subscribeCount = 0;

  override publish(): void {}

  override subscribe(
    orgId: string,
    patterns: readonly string[],
    handler: (envelope: HostEventEnvelope) => void,
  ): HostEventSubscription {
    for (const pattern of patterns) {
      this.subscribeCount += 1;
      this.subs.set(`${orgId}::${pattern}`, { closed: false, handler });
    }
    return {
      close: () => {
        for (const pattern of patterns) {
          const sub = this.subs.get(`${orgId}::${pattern}`);
          if (sub !== undefined) {
            sub.closed = true;
          }
          this.subs.delete(`${orgId}::${pattern}`);
        }
      },
    };
  }

  emit(orgId: string, envelope: HostEventEnvelope): void {
    for (const [key, sub] of this.subs) {
      if (!key.startsWith(`${orgId}::`)) {
        continue;
      }
      const pattern = key.slice(orgId.length + 2);
      if (matchesEventPattern(pattern, envelope.name)) {
        sub.handler(envelope);
      }
    }
  }
}

export class CountingGate extends SourceWatchGatePort {
  acquires: string[] = [];
  releases = 0;
  stopped: Array<{ orgId: string; sourceId: string }> = [];

  override acquire(orgId: string): () => void {
    this.acquires.push(orgId);
    return () => {
      this.releases += 1;
    };
  }

  override async stopSource(orgId: string, sourceId: string): Promise<void> {
    this.stopped.push({ orgId, sourceId });
  }
}

export class StubCatalog extends EventCatalogPort {
  entries: EventCatalogEntry[] = [];

  override async list(): Promise<EventCatalogEntry[]> {
    return this.entries;
  }

  override accepts(): boolean {
    return true;
  }
}

export class RecordingFires extends EventSubscriptionFirePort {
  readonly inputs: FireTriggerInput[] = [];

  override fire(input: FireTriggerInput): Promise<unknown> {
    this.inputs.push(input);
    return Promise.resolve({ outcome: 'fired' });
  }
}

export class StubAutomationEvents extends AutomationEventsPort {
  readonly listeners: AutomationChangedListener[] = [];

  override publish(): void {}

  override subscribe(listener: AutomationChangedListener): () => void {
    this.listeners.push(listener);
    return () => {
      const index = this.listeners.indexOf(listener);
      if (index >= 0) {
        this.listeners.splice(index, 1);
      }
    };
  }

  frame(orgId: string): void {
    for (const listener of this.listeners) {
      listener({ orgId, kind: 'x.y', action: 'changed' });
    }
  }
}

export class StubRegistry extends ContributionRegistryPort {
  private readonly handlers = new Map<string, Set<ContributionChangeHandler>>();

  override activate(): void {}
  override deactivate(): void {}
  override swap(): void {}
  override contributions(): readonly ContributionRecord[] {
    return [];
  }

  override onChange(orgId: string, family: string, handler: ContributionChangeHandler): () => void {
    const key = `${orgId}/${family}`;
    const set = this.handlers.get(key) ?? new Set<ContributionChangeHandler>();
    set.add(handler);
    this.handlers.set(key, set);
    return () => {
      set.delete(handler);
    };
  }

  change(orgId: string, family: string, kind: ContributionChangeKind): void {
    for (const handler of this.handlers.get(`${orgId}/${family}`) ?? []) {
      handler({ kind, orgId, family, addonId: 'acme.feed' });
    }
  }
}

export interface Fixture {
  engine: EventTriggerEngine;
  bus: SpyBus;
  gate: CountingGate;
  catalog: StubCatalog;
  fires: RecordingFires;
  automation: StubAutomationEvents;
  registry: StubRegistry;
  instances: FakeTriggerInstanceRepository;
  contributor: AddonTriggerCatalogContributor;
  orgs: FakeOrgStore;
}

export class FakeOrgStore extends OrgMachineStore {
  private readonly rows = new Map<string, MachineOrgEntry>();

  override list(): MachineOrgEntry[] {
    return [...this.rows.values()];
  }

  override upsert(entry: MachineOrgEntry): void {
    this.rows.set(entry.orgId, entry);
  }

  override remove(orgId: string): void {
    this.rows.delete(orgId);
  }

  override getActive(): string | null {
    return this.list()[0]?.orgId ?? null;
  }

  override setActive(): void {}

  override get(orgId: string): MachineOrgEntry | undefined {
    return this.rows.get(orgId);
  }
}

export function fixture(
  instances: FakeTriggerInstanceRepository = new FakeTriggerInstanceRepository(),
): Fixture {
  const bus = new SpyBus();
  const gate = new CountingGate();
  const catalog = new StubCatalog();
  const fires = new RecordingFires();
  const automation = new StubAutomationEvents();
  const registry = new StubRegistry();
  const contributor = new AddonTriggerCatalogContributor(
    instances,
    new FakeBindingRepository(),
    new FakeOrgAddonRepository(),
    new FakePackageCatalog(),
    new FakeAutomationActivity(),
  );
  const orgs = new FakeOrgStore();
  const engine = new EventTriggerEngine(
    bus,
    instances,
    fires,
    automation,
    gate,
    orgs,
    catalog,
    contributor,
    registry,
    new FakeLogger(),
  );
  return {
    engine,
    bus,
    gate,
    catalog,
    fires,
    automation,
    registry,
    instances,
    contributor,
    orgs,
  };
}

export function instanceRow(over: Partial<TriggerInstanceRow>): TriggerInstanceRow {
  return {
    id: 'i1',
    orgId: ORG,
    addonId: 'platform',
    triggerId: 'subscription',
    label: 'sub',
    configJson: '{}',
    instructions: '',
    targetJson: '{}',
    enabled: true,
    once: false,
    archivedAt: null,
    archivedFromEnabled: true,
    createdByUserId: null,
    createdAt: 't0',
    updatedAt: 't0',
    ...over,
  };
}

export function platformRow(events: string, filters?: string): TriggerInstanceRow {
  return instanceRow({
    configJson: JSON.stringify(filters === undefined ? { events } : { events, filters }),
  });
}

export function envelope(
  name: string,
  payload: Record<string, unknown>,
  occurredAt = '2026-01-01T00:00:00.000Z',
): HostEventEnvelope {
  return { name, version: 1, orgId: ORG, occurredAt, payload };
}

export function triggerKind(kind: string, source?: TriggerSource): TriggerSchema {
  return {
    kind,
    title: 'K',
    description: '',
    configFields: [],
    ...(source === undefined ? {} : { source }),
  };
}

export function owner(addonId: string): { orgId: string; addonId: string; version: string } {
  return { orgId: ORG, addonId, version: '1.0.0' };
}
