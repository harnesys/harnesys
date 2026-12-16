import type { AddonPackageView, AddonTrust, OrgAddonSummary } from '@harnesys/contracts';

export interface AddonCardModel {
  id: string;
  title: string;
  description: string;
  icon?: string;
  color?: string;
  versions: Array<{ version: string; trust: AddonTrust }>;
  org: OrgAddonSummary | null;
}

export function buildCards(
  packages: AddonPackageView[],
  orgAddons: OrgAddonSummary[],
): AddonCardModel[] {
  const byId = new Map<string, AddonCardModel>();
  for (const pkg of packages) {
    const existing = byId.get(pkg.id);
    if (existing) {
      existing.versions.push({ version: pkg.version, trust: pkg.trust });
      fillBranding(existing, pkg.icon, pkg.color);
      continue;
    }
    byId.set(pkg.id, packageCard(pkg));
  }
  for (const org of orgAddons) {
    const existing = byId.get(org.addonId);
    if (existing) {
      existing.org = org;
      fillBranding(existing, org.icon, org.color);
      continue;
    }
    byId.set(org.addonId, orgCard(org));
  }
  return [...byId.values()].sort((a, b) => a.title.localeCompare(b.title));
}

function packageCard(pkg: AddonPackageView): AddonCardModel {
  const card: AddonCardModel = {
    id: pkg.id,
    title: pkg.title,
    description: pkg.description,
    versions: [{ version: pkg.version, trust: pkg.trust }],
    org: null,
  };
  fillBranding(card, pkg.icon, pkg.color);
  return card;
}

function orgCard(org: OrgAddonSummary): AddonCardModel {
  const card: AddonCardModel = {
    id: org.addonId,
    title: org.title,
    description: org.description,
    versions: [],
    org,
  };
  fillBranding(card, org.icon, org.color);
  return card;
}

function fillBranding(card: AddonCardModel, icon?: string, color?: string): void {
  if (card.icon === undefined && icon !== undefined) {
    card.icon = icon;
  }
  if (card.color === undefined && color !== undefined) {
    card.color = color;
  }
}
