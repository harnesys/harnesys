import { BindingRepositoryPort } from '../../../domain/addons/ports/binding-repository.port.ts';
import type { OrgAddonRow } from '../../../domain/addons/ports/org-addon-repository.port.ts';

export class NoopBindings extends BindingRepositoryPort {
  async list() {
    return [];
  }
  async accountsFor() {
    return [];
  }
  async byAccount() {
    return [];
  }
  async add(): Promise<void> {}
  async remove(): Promise<void> {}
  async setBindings(): Promise<void> {}
  async removeAddon(): Promise<void> {}
}

export function addonRow(orgId: string, addonId: string, version: string): OrgAddonRow {
  return {
    orgId,
    addonId,
    version,
    enabled: true,
    grantsJson: '[]',
    grantsDigest: '',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: '2026-12-02T00:00:00.000Z',
    updatedAt: '2026-12-02T00:00:00.000Z',
  };
}
