import type { VaultEntryKind } from '@harnesys/contracts';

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
