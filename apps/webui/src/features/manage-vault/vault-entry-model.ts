import type { VaultEntry, VaultEntryKind } from '@harnesys/contracts';
import type { ProviderPublic } from '@harnesys/studio-shared';

export interface VaultEntryInput {
  name: string;
  kind: VaultEntryKind;
  value: string;
}

export const VAULT_KIND_OPTIONS = [
  { value: 'secret', label: 'Secret' },
  { value: 'variable', label: 'Variable' },
] as const;

export function vaultKindLabel(kind: VaultEntryKind): string {
  return kind === 'secret' ? 'Secret' : 'Variable';
}

export function vaultReference(name: string, kind: VaultEntryKind): string {
  return `${kind === 'secret' ? 'secret' : 'var'}:${name}`;
}

export function vaultEntryKey(entry: { name: string; kind: VaultEntryKind }): string {
  return `${entry.kind}:${entry.name}`;
}

export const VAULT_FILTERS = ['all', 'secret', 'variable'] as const;
export type VaultFilter = (typeof VAULT_FILTERS)[number];

export function providersUsingSecret(
  entry: VaultEntry,
  providers: ProviderPublic[],
): ProviderPublic[] {
  if (entry.kind !== 'secret') {
    return [];
  }
  return providers.filter((provider) => provider.apiKeySecretName === entry.name);
}

export const VAULT_FILTER_LABELS: Record<VaultFilter, string> = {
  all: 'All',
  secret: 'Secrets',
  variable: 'Variables',
};

export function deleteDescription(entry: VaultEntry, users: ProviderPublic[]): string {
  if (entry.kind !== 'secret') {
    return 'References to this variable will resolve empty until you recreate it.';
  }
  const usedBy = users.length > 0 ? `Used by ${users.map((item) => item.name).join(', ')}. ` : '';
  return `${usedBy}Anything that references this secret will stop resolving until you recreate it.`;
}
