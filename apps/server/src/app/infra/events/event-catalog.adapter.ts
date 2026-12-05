import { Injectable } from '@harnesys/brix';
import type { AddonManifest, EventDescriptor } from '@harnesys/sdk';
import { EventDescriptorSchema } from '@harnesys/sdk';
import { z } from 'zod';
import { AddonPackageCatalogPort } from '../../domain/addons/ports/addon-package-catalog.port.ts';
import { OrgAddonRepositoryPort } from '../../domain/addons/ports/org-addon-repository.port.ts';
import type { EventCatalogEntry } from '../../domain/events/event-catalog.port.ts';
import { EventCatalogPort } from '../../domain/events/event-catalog.port.ts';
import { addonEventName, namespaceOf, PLATFORM_NAMESPACE } from '../../domain/events/event-name.ts';
import { HOST_EVENT_CATALOG, hostEventDefinition } from '../../domain/events/host-event-catalog.ts';
import { l10nText } from '../addons/families/shared.ts';

@Injectable()
export class EventCatalogAdapter extends EventCatalogPort {
  constructor(
    private readonly packages: AddonPackageCatalogPort,
    private readonly orgAddons: OrgAddonRepositoryPort,
  ) {
    super();
  }

  override async list(orgId: string): Promise<EventCatalogEntry[]> {
    const entries: EventCatalogEntry[] = HOST_EVENT_CATALOG.map((definition) => {
      const entry: EventCatalogEntry = { name: definition.name, source: 'platform' };
      if (definition.title !== undefined) {
        entry.title = definition.title;
      }
      if (definition.description !== undefined) {
        entry.description = definition.description;
      }
      if (definition.dedup !== undefined) {
        entry.dedup = definition.dedup;
      }
      entry.payload = z.toJSONSchema(definition.payload);
      return entry;
    });
    const seen = new Set(entries.map((entry) => entry.name));
    for (const pkg of this.packages.listInstalled()) {
      const available = await this.isEnabled(orgId, pkg.id);
      for (const descriptor of eventContributions(pkg.manifest)) {
        const name = addonEventName(pkg.id, descriptor.domain, descriptor.name);
        if (seen.has(name)) {
          continue;
        }
        seen.add(name);
        entries.push(toAddonEntry(pkg.id, name, descriptor, available));
      }
    }
    return entries;
  }

  override accepts(_orgId: string, name: string): boolean {
    if (hostEventDefinition(name)) {
      return true;
    }
    const addonId = namespaceOf(name);
    if (addonId === null || addonId === PLATFORM_NAMESPACE) {
      return false;
    }
    const pkg = this.packages.find(addonId);
    if (pkg === undefined) {
      return false;
    }
    return eventContributions(pkg.manifest).some(
      (descriptor) => addonEventName(addonId, descriptor.domain, descriptor.name) === name,
    );
  }

  private async isEnabled(orgId: string, addonId: string): Promise<boolean> {
    return (await this.orgAddons.find(orgId, addonId))?.enabled === true;
  }
}

function eventContributions(manifest: AddonManifest): EventDescriptor[] {
  const descriptors: EventDescriptor[] = [];
  for (const contribution of manifest.contributions) {
    if (contribution.family !== 'event') {
      continue;
    }
    const parsed = EventDescriptorSchema.safeParse(contribution.descriptor);
    if (parsed.success) {
      descriptors.push(parsed.data);
    }
  }
  return descriptors;
}

function toAddonEntry(
  addonId: string,
  name: string,
  descriptor: EventDescriptor,
  available: boolean,
): EventCatalogEntry {
  const entry: EventCatalogEntry = { name, source: { addonId, available } };
  if (descriptor.title !== undefined) {
    entry.title = l10nText(descriptor.title);
  }
  if (descriptor.description !== undefined) {
    entry.description = l10nText(descriptor.description);
  }
  if (descriptor.dedup !== undefined) {
    entry.dedup = descriptor.dedup;
  }
  return entry;
}
