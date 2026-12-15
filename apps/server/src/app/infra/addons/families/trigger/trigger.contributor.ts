import { Injectable } from '@harnesys/brix';
import type { AutomationItem, AutomationKind } from '@harnesys/contracts';
import { automationTargetKindOf, globalTriggerKind } from '@harnesys/contracts';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import type { z } from 'zod';
import type { OwnerKey } from '../../../../domain/addons/owner.ts';
import { ownerKeyId } from '../../../../domain/addons/owner.ts';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
  PLATFORM_TRIGGER_VERSION,
} from '../../../../domain/addons/platform-trigger.ts';
import { AddonPackageCatalogPort } from '../../../../domain/addons/ports/addon-package-catalog.port.ts';
import { BindingRepositoryPort } from '../../../../domain/addons/ports/binding-repository.port.ts';
import { OrgAddonRepositoryPort } from '../../../../domain/addons/ports/org-addon-repository.port.ts';
import type { TriggerInstanceRow } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { TriggerInstanceRepositoryPort } from '../../../../domain/addons/ports/trigger-instance-repository.port.ts';
import { AutomationActivityPort } from '../../../../domain/automations/automation-activity.port.ts';
import type { AutomationCatalogItemsOptions } from '../../../../domain/automations/automation-catalog.port.ts';
import { AutomationCatalogContributorPort } from '../../../../domain/automations/automation-catalog-contributor.port.ts';
import { channelConnectionState } from '../../../notifications/channel-connection.ts';
import { l10nText } from '../shared.ts';

export type TriggerSchema = z.infer<typeof TriggerDescriptorSchema>;

export interface KindEntry {
  owner: OwnerKey;
  descriptor: TriggerSchema;
}

@Injectable()
export class AddonTriggerCatalogContributor extends AutomationCatalogContributorPort {
  private readonly entries = new Map<string, KindEntry>();

  add(owner: OwnerKey, descriptor: TriggerSchema): void {
    this.entries.set(ownerKeyId(owner), { owner, descriptor });
  }

  removeOwner(owner: OwnerKey): void {
    this.entries.delete(ownerKeyId(owner));
  }

  sourceDescriptor(orgId: string, addonId: string, triggerId: string): TriggerSchema | undefined {
    for (const entry of this.entries.values()) {
      if (
        entry.owner.orgId === orgId &&
        entry.owner.addonId === addonId &&
        entry.descriptor.kind === triggerId &&
        entry.descriptor.source !== undefined
      ) {
        return entry.descriptor;
      }
    }
    return undefined;
  }

  override async kinds(orgId: string): Promise<AutomationKind[]> {
    const kinds: AutomationKind[] = [this.platformKind()];
    for (const entry of this.entries.values()) {
      if (entry.owner.orgId !== orgId || entry.owner.addonId === PLATFORM_TRIGGER_OWNER) {
        continue;
      }
      const connected = await this.connectionConnected(entry.owner, entry.descriptor);
      const pkg = this.catalog.find(entry.owner.addonId);
      kinds.push({
        kind: globalTriggerKind(entry.owner.addonId, entry.descriptor.kind),
        integrationId: entry.owner.addonId,
        source: 'addon',
        label: l10nText(entry.descriptor.title),
        description: l10nText(entry.descriptor.description),
        icon: entry.descriptor.icon ?? pkg?.icon ?? 'zap',
        color: entry.descriptor.color ?? pkg?.color ?? '',
        requiresConnection: entry.descriptor.connection !== undefined,
        connected,
      });
    }
    return kinds;
  }

  override async items(
    orgId: string,
    options?: AutomationCatalogItemsOptions,
  ): Promise<AutomationItem[]> {
    const items: AutomationItem[] = await this.itemsForEntry(
      orgId,
      this.platformEntry(orgId),
      options,
    );
    for (const entry of this.entries.values()) {
      if (entry.owner.orgId !== orgId || entry.owner.addonId === PLATFORM_TRIGGER_OWNER) {
        continue;
      }
      items.push(...(await this.itemsForEntry(orgId, entry, options)));
    }
    return items;
  }

  private platformEntry(orgId: string): KindEntry {
    return {
      owner: { orgId, addonId: PLATFORM_TRIGGER_OWNER, version: PLATFORM_TRIGGER_VERSION },
      descriptor: PLATFORM_SUBSCRIPTION_DESCRIPTOR,
    };
  }

  private platformKind(): AutomationKind {
    return {
      kind: globalTriggerKind(PLATFORM_TRIGGER_OWNER, PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind),
      integrationId: PLATFORM_TRIGGER_OWNER,
      source: 'addon',
      label: l10nText(PLATFORM_SUBSCRIPTION_DESCRIPTOR.title),
      description: l10nText(PLATFORM_SUBSCRIPTION_DESCRIPTOR.description),
      icon: PLATFORM_SUBSCRIPTION_DESCRIPTOR.icon ?? 'zap',
      color: PLATFORM_SUBSCRIPTION_DESCRIPTOR.color ?? '',
      requiresConnection: false,
      connected: true,
    };
  }

  private async itemsForEntry(
    orgId: string,
    entry: KindEntry,
    options?: AutomationCatalogItemsOptions,
  ): Promise<AutomationItem[]> {
    const connected =
      entry.owner.addonId === PLATFORM_TRIGGER_OWNER ||
      (await this.connectionConnected(entry.owner, entry.descriptor));
    return (
      await this.instances.list(
        orgId,
        entry.owner.addonId,
        options?.archived === true ? { archived: true } : undefined,
      )
    )
      .filter((row) => row.triggerId === entry.descriptor.kind)
      .map((row) => this.itemOfRow(orgId, entry, row, connected));
  }

  private itemOfRow(
    orgId: string,
    entry: KindEntry,
    row: TriggerInstanceRow,
    connected: boolean,
  ): AutomationItem {
    const target = parseTarget(row.targetJson);
    return {
      id: row.id,
      orgId,
      integrationId: entry.owner.addonId,
      kind: globalTriggerKind(entry.owner.addonId, row.triggerId),
      source: 'addon',
      label: row.label,
      description: '',
      status: row.enabled ? 'active' : 'paused',
      running: this.activity.isRunning(orgId, row.id),
      threadId: typeof target.threadId === 'string' ? target.threadId : null,
      targetAgentId: typeof target.agentId === 'string' ? target.agentId : null,
      targetKind: automationTargetKindOf(target.kind),
      channel: typeof target.channel === 'string' ? target.channel : null,
      connection: {
        required: entry.descriptor.connection !== undefined,
        connected,
      },
      meta: {},
      availableAt: null,
      archivedAt: row.archivedAt,
      updatedAt: row.updatedAt,
    };
  }

  private async connectionConnected(owner: OwnerKey, descriptor: TriggerSchema): Promise<boolean> {
    return (
      (await channelConnectionState(
        owner.orgId,
        owner.addonId,
        descriptor.connection,
        this.orgAddons,
        this.bindings,
      )) === 'connected'
    );
  }

  constructor(
    private readonly instances: TriggerInstanceRepositoryPort,
    private readonly bindings: BindingRepositoryPort,
    private readonly orgAddons: OrgAddonRepositoryPort,
    private readonly catalog: AddonPackageCatalogPort,
    private readonly activity: AutomationActivityPort,
  ) {
    super();
  }
}

function parseTarget(targetJson: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(targetJson);
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    return {};
  }
  return {};
}
