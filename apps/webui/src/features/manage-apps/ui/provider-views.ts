import type {
  AccountView,
  AppView,
  CatalogResponse,
  ProviderCatalogEntry,
} from '@harnesys/contracts';
import { buildKindIndex } from '../model/catalog.ts';

export interface ProviderCounts {
  apps: number;
  accounts: number;
  problems: string[];
  lastVerifiedAt: number | null;
}

export interface ProviderView {
  provider: ProviderCatalogEntry;
  counts: ProviderCounts;
}

export function providerViews(
  catalog: CatalogResponse,
  apps: AppView[],
  accounts: AccountView[],
): ProviderView[] {
  const index = buildKindIndex(catalog);
  return catalog.providers.map((provider) => {
    const providerApps = apps.filter(
      (app) => index.appKinds.get(app.kind)?.provider === provider.id,
    );
    const providerAccounts = accounts.filter(
      (account) => index.accountKinds.get(account.kind)?.provider === provider.id,
    );
    const problems: string[] = [];
    if (providerApps.some((app) => app.status === 'invalid')) {
      problems.push('app invalid');
    }
    if (providerAccounts.some((account) => account.status === 'expired')) {
      problems.push('expired');
    }
    if (providerAccounts.some((account) => account.status === 'error')) {
      problems.push('account error');
    }
    const verifiedAt = providerApps
      .map((app) => app.verifiedAt)
      .concat(providerAccounts.map((account) => account.verifiedAt))
      .filter((value): value is number => value !== null);
    return {
      provider,
      counts: {
        apps: providerApps.length,
        accounts: providerAccounts.length,
        problems,
        lastVerifiedAt: verifiedAt.length > 0 ? Math.max(...verifiedAt) : null,
      } satisfies ProviderCounts,
    };
  });
}

export function isConnected(counts: ProviderCounts): boolean {
  return counts.apps + counts.accounts > 0;
}

export function providerSearchText(provider: ProviderCatalogEntry): string {
  return [
    provider.id,
    provider.label,
    provider.description,
    ...provider.appKinds.flatMap((kind) => [kind.label, kind.kind]),
    ...provider.accountKinds.flatMap((kind) => [kind.label, kind.kind]),
  ]
    .join(' ')
    .toLowerCase();
}
