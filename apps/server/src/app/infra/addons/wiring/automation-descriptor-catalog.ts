import type { TriggerDescriptor } from '@harnesys/sdk';
import { TriggerDescriptorSchema } from '@harnesys/sdk';
import { AddonException } from '../../../domain/addons/errors.ts';
import {
  PLATFORM_SUBSCRIPTION_DESCRIPTOR,
  PLATFORM_TRIGGER_OWNER,
  platformSubscriptionDescriptor,
} from '../../../domain/addons/platform-trigger.ts';
import type { AddonPackageCatalogPort } from '../../../domain/addons/ports/addon-package-catalog.port.ts';
import type { BindingRepositoryPort } from '../../../domain/addons/ports/binding-repository.port.ts';
import type { OrgAddonRepositoryPort } from '../../../domain/addons/ports/org-addon-repository.port.ts';
import { textOf } from './automation-admin.mapper.ts';
export function descriptorsOf(
  catalog: AddonPackageCatalogPort,
  addonId: string,
  version: string,
): TriggerDescriptor[] {
  const pkg = catalog.find(addonId, version);
  if (!pkg) {
    return [];
  }
  const descriptors: TriggerDescriptor[] = [];
  for (const contribution of pkg.manifest.contributions) {
    if (contribution.family !== 'trigger') {
      continue;
    }
    const parsed = TriggerDescriptorSchema.safeParse(contribution.descriptor);
    if (parsed.success) {
      descriptors.push(parsed.data);
    }
  }
  return descriptors;
}

export function addonTitleOf(
  catalog: AddonPackageCatalogPort,
  addonId: string,
  version: string,
): string {
  const pkg = catalog.find(addonId, version);
  return pkg ? textOf(pkg.manifest.title, addonId) : addonId;
}

export async function findDescriptor(
  deps: { orgAddons: OrgAddonRepositoryPort; catalog: AddonPackageCatalogPort },
  orgId: string,
  addonId: string,
  kind: string,
): Promise<TriggerDescriptor | null> {
  if (addonId === PLATFORM_TRIGGER_OWNER) {
    return kind === PLATFORM_SUBSCRIPTION_DESCRIPTOR.kind ? PLATFORM_SUBSCRIPTION_DESCRIPTOR : null;
  }
  const installed = await deps.orgAddons.find(orgId, addonId);
  if (installed === null) {
    return null;
  }
  return (
    descriptorsOf(deps.catalog, addonId, installed.version).find((entry) => entry.kind === kind) ??
    null
  );
}

export async function requireDescriptor(
  deps: { orgAddons: OrgAddonRepositoryPort; catalog: AddonPackageCatalogPort },
  orgId: string,
  addonId: string,
  kind: string,
): Promise<TriggerDescriptor> {
  if (addonId === PLATFORM_TRIGGER_OWNER) {
    return platformSubscriptionDescriptor(kind);
  }
  const row = await deps.orgAddons.find(orgId, addonId);
  if (row === null || !row.enabled) {
    throw new AddonException('not_found', 404, `Addon is not enabled: ${addonId}`);
  }
  const descriptor = await findDescriptor(deps, orgId, addonId, kind);
  if (descriptor === null) {
    throw new AddonException('not_found', 404, `Trigger kind is not declared: ${addonId}/${kind}`);
  }
  return descriptor;
}

export async function assertConnection(
  deps: { bindings: BindingRepositoryPort },
  orgId: string,
  addonId: string,
  descriptor: TriggerDescriptor,
): Promise<void> {
  if (descriptor.connection === undefined) {
    return;
  }
  const accounts = await deps.bindings.accountsFor(orgId, addonId, descriptor.connection);
  if (accounts.length === 0) {
    throw new AddonException(
      'invalid_params',
      422,
      `trigger ${descriptor.kind} requires connection ${descriptor.connection}; connect the account first`,
    );
  }
}
