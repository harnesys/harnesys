import { Injectable, Logger, type ModuleDestroyHook, type ModuleInitHook } from '@harnesys/brix';
import type { FireTriggerInput } from '../../../../application/addons/triggers/fire-trigger.use-case.ts';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
} from '../../../../domain/addons/platform-trigger.ts';
import { ContributionRegistryPort } from '../../../../domain/addons/ports/contribution-registry.port.ts';
import type { TriggerInstanceRow } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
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
import { splitEventPatterns } from '../../../../domain/events/subscription-patterns.ts';
import { OrgMachineStore } from '../../../../domain/machine/org-machine-store.port.ts';
import { SourceWatchGatePort } from '../../../../domain/source/source-watch-gate.port.ts';
import { EventSubscriptionFirePort } from './event-fire.port.ts';
import {
  filtersOf,
  flattenPayload,
  matchFilters,
  parseConfigObject,
  payloadText,
  resolveRunKey,
  type SubscriptionEntry,
} from './event-subscription.ts';
import type { TriggerSchema } from './trigger.contributor.ts';
import { AddonTriggerCatalogContributor } from './trigger.contributor.ts';

const SOURCE_EVENT_PROBE = 'platform:sources:changed';

type CatalogCache = Map<string, EventCatalogEntry>;

interface OrgEngineState {
  index: Map<string, SubscriptionEntry[]>;
  subs: Map<string, HostEventSubscription>;
  gateReleases: Map<string, () => void>;
  catalogByName: CatalogCache;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

@Injectable()
export class EventTriggerEngine implements ModuleInitHook, ModuleDestroyHook {
  private readonly log: Logger;
  private readonly orgs = new Map<string, OrgEngineState>();
  private readonly changeReleases = new Map<string, () => void>();
  private readonly rescanGenerations = new Map<string, number>();
  private readonly dispatched = new WeakMap<HostEventEnvelope, Set<string>>();
  private unsubscribeAutomation: (() => void) | null = null;

  constructor(
    private readonly bus: EventBusPort,
    private readonly triggers: TriggerInstanceRepositoryPort,
    private readonly fire: EventSubscriptionFirePort,
    private readonly automationEvents: AutomationEventsPort,
    private readonly watchGate: SourceWatchGatePort,
    private readonly machineOrgs: OrgMachineStore,
    private readonly catalog: EventCatalogPort,
    private readonly contributor: AddonTriggerCatalogContributor,
    private readonly registry: ContributionRegistryPort,
    logger: Logger,
  ) {
    this.log = logger.child('event-trigger-engine');
  }

  async onModuleInit(): Promise<void> {
    const listener: AutomationChangedListener = (frame) => {
      void this.rescan(frame.orgId).catch((error: unknown) => {
        this.log.warn({ orgId: frame.orgId, err: errorText(error) }, 'subscription rescan failed');
      });
    };
    this.unsubscribeAutomation = this.automationEvents.subscribe(listener);
    for (const org of this.machineOrgs.list()) {
      const orgId = org.orgId;
      try {
        await this.rescan(orgId);
      } catch (error) {
        this.log.warn({ orgId, err: errorText(error) }, 'subscription boot rescan failed');
      }
    }
    this.log.info({ orgs: this.orgs.size }, 'event trigger engine armed');
  }

  onModuleDestroy(): void {
    this.unsubscribeAutomation?.();
    this.unsubscribeAutomation = null;
    for (const orgId of [...this.orgs.keys()]) {
      this.teardownOrg(orgId);
    }
  }

  async rescan(orgId: string): Promise<void> {
    this.ensureChangeSubscription(orgId);
    const generation = (this.rescanGenerations.get(orgId) ?? 0) + 1;
    this.rescanGenerations.set(orgId, generation);
    const index = new Map<string, SubscriptionEntry[]>();
    for (const row of await this.triggers.list(orgId)) {
      if (!row.enabled) {
        continue;
      }
      for (const entry of this.subscriptionsOf(orgId, row)) {
        const bucket = index.get(entry.pattern) ?? [];
        bucket.push(entry);
        index.set(entry.pattern, bucket);
      }
    }
    if (this.rescanGenerations.get(orgId) !== generation) {
      return;
    }
    const state = this.orgs.get(orgId) ?? {
      index: new Map<string, SubscriptionEntry[]>(),
      subs: new Map<string, HostEventSubscription>(),
      gateReleases: new Map<string, () => void>(),
      catalogByName: new Map<string, EventCatalogEntry>(),
    };
    const catalogByName = await this.loadCatalogCache(orgId);
    if (this.rescanGenerations.get(orgId) !== generation) {
      return;
    }
    this.syncSubscriptions(orgId, state, index);
    state.index = index;
    state.catalogByName = catalogByName ?? state.catalogByName;
    this.orgs.set(orgId, state);
  }
  private syncSubscriptions(
    orgId: string,
    state: OrgEngineState,
    index: Map<string, SubscriptionEntry[]>,
  ): void {
    for (const [pattern, sub] of state.subs) {
      if (index.has(pattern)) {
        continue;
      }
      sub.close();
      state.subs.delete(pattern);
      this.releaseGate(state, pattern);
    }
    for (const pattern of index.keys()) {
      if (state.subs.has(pattern)) {
        continue;
      }
      state.subs.set(
        pattern,
        this.bus.subscribe(orgId, [pattern], (envelope) => {
          this.onEvent(orgId, envelope);
        }),
      );
      if (matchesEventPattern(pattern, SOURCE_EVENT_PROBE)) {
        state.gateReleases.set(pattern, this.watchGate.acquire(orgId));
      }
    }
  }

  onEvent(orgId: string, envelope: HostEventEnvelope): void {
    try {
      this.dispatchMatches(orgId, envelope, this.dispatched);
    } catch (error) {
      this.log.warn(
        { orgId, event: envelope.name, err: errorText(error) },
        'subscription event dispatch failed',
      );
    }
  }

  private ensureChangeSubscription(orgId: string): void {
    if (this.changeReleases.has(orgId)) {
      return;
    }
    this.changeReleases.set(
      orgId,
      this.registry.onChange(orgId, 'trigger', () => {
        void this.rescan(orgId).catch((error: unknown) => {
          this.log.warn(
            { orgId, err: errorText(error) },
            'subscription rescan after contribution change failed',
          );
        });
      }),
    );
  }

  private subscriptionsOf(orgId: string, row: TriggerInstanceRow): SubscriptionEntry[] {
    const config = parseConfigObject(row.configJson);
    if (config === null) {
      this.log.warn(
        { orgId, instanceId: row.id },
        'trigger instance config is not a JSON object; skipped',
      );
      return [];
    }
    return this.patternsOf(orgId, row, config).map((pattern) => ({
      addonId: row.addonId,
      instanceId: row.id,
      triggerId: row.triggerId,
      pattern,
      filtersJson: filtersOf(config),
    }));
  }

  private patternsOf(
    orgId: string,
    row: TriggerInstanceRow,
    config: Record<string, unknown>,
  ): string[] {
    if (row.addonId === PLATFORM_TRIGGER_OWNER) {
      if (row.triggerId !== PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind) {
        return [];
      }
      return splitEventPatterns(config.events);
    }
    return this.sourcePatternsOf(orgId, row, config);
  }

  private sourcePatternsOf(
    orgId: string,
    row: TriggerInstanceRow,
    config: Record<string, unknown>,
  ): string[] {
    const descriptor: TriggerSchema | undefined = this.contributor.sourceDescriptor(
      orgId,
      row.addonId,
      row.triggerId,
    );
    const source = descriptor?.source;
    if (source === undefined) {
      return [];
    }
    const raw =
      source.pattern ??
      (source.patternField === undefined ? undefined : config[source.patternField]);
    return splitEventPatterns(raw);
  }

  private dispatchMatches(
    orgId: string,
    envelope: HostEventEnvelope,
    dispatched: WeakMap<HostEventEnvelope, Set<string>>,
  ): void {
    const state = this.orgs.get(orgId);
    if (state === undefined) {
      return;
    }
    const fired = dispatched.get(envelope) ?? new Set<string>();
    dispatched.set(envelope, fired);
    for (const [pattern, entries] of state.index) {
      if (!matchesEventPattern(pattern, envelope.name)) {
        continue;
      }
      for (const entry of entries) {
        if (fired.has(entry.instanceId)) {
          continue;
        }
        fired.add(entry.instanceId);
        this.fireEntry(orgId, entry, envelope, state.catalogByName);
      }
    }
  }

  private fireEntry(
    orgId: string,
    entry: SubscriptionEntry,
    envelope: HostEventEnvelope,
    catalogByName: CatalogCache,
  ): void {
    const filters = matchFilters(entry.filtersJson, envelope.payload);
    if (filters === 'invalid') {
      this.log.warn(
        { orgId, instanceId: entry.instanceId },
        'subscription filters JSON is invalid; entry matches nothing',
      );
      return;
    }
    if (filters === 'rejected') {
      return;
    }
    const eventDef = catalogByName.get(envelope.name);
    const input: FireTriggerInput = {
      orgId,
      addonId: entry.addonId,
      instanceId: entry.instanceId,
      runKey: resolveRunKey(envelope.name, envelope.occurredAt, envelope.payload, eventDef?.dedup),
      title: eventDef?.title ?? envelope.name,
      text: payloadText(envelope.payload),
      fields: flattenPayload(envelope.payload),
      payload: envelope.payload,
    };
    void this.fire
      .fire(input)
      .catch((error: unknown) =>
        this.log.warn(
          { orgId, instanceId: entry.instanceId, err: errorText(error) },
          'subscription fire failed',
        ),
      );
  }
  private async loadCatalogCache(orgId: string): Promise<CatalogCache | null> {
    try {
      const catalogByName: CatalogCache = new Map();
      for (const entry of await this.catalog.list(orgId)) {
        catalogByName.set(entry.name, entry);
      }
      return catalogByName;
    } catch (error) {
      this.log.warn(
        { orgId, err: errorText(error) },
        'event catalog listing failed; keeping previous catalog cache',
      );
      return null;
    }
  }

  private releaseGate(state: OrgEngineState, pattern: string): void {
    const release = state.gateReleases.get(pattern);
    if (release === undefined) {
      return;
    }
    state.gateReleases.delete(pattern);
    release();
  }

  private teardownOrg(orgId: string): void {
    const state = this.orgs.get(orgId);
    if (state === undefined) {
      return;
    }
    for (const sub of state.subs.values()) {
      sub.close();
    }
    for (const pattern of [...state.gateReleases.keys()]) {
      this.releaseGate(state, pattern);
    }
    this.changeReleases.get(orgId)?.();
    this.changeReleases.delete(orgId);
    this.rescanGenerations.delete(orgId);
    this.orgs.delete(orgId);
  }
}
