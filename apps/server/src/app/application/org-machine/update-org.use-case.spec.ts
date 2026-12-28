import { describe, expect, test } from 'bun:test';
import type { MachineOrgEntry } from '@harnesys/contracts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';
import { UpdateOrgUseCase } from './update-org.use-case.ts';

class FakeStore extends OrgMachineStore {
  constructor(private entries: MachineOrgEntry[]) {
    super();
  }
  list(): MachineOrgEntry[] {
    return this.entries;
  }
  upsert(entry: MachineOrgEntry): void {
    const index = this.entries.findIndex((row) => row.orgId === entry.orgId);
    if (index === -1) {
      this.entries.push(entry);
    } else {
      this.entries[index] = entry;
    }
  }
  remove(): void {}
  getActive(): string | null {
    return this.entries[0]?.orgId ?? null;
  }
  setActive(): void {}
  get(orgId: string): MachineOrgEntry | undefined {
    return this.entries.find((entry) => entry.orgId === orgId);
  }
}

class FakeOrgDb extends OrgDbPort {
  renamed: Array<{ orgId: string; name: string }> = [];
  async bootstrap(): Promise<void> {}
  async bootstrapForImport(): Promise<void> {}
  async rename(orgId: string, name: string): Promise<void> {
    this.renamed.push({ orgId, name });
  }
  async remove(): Promise<void> {}
  async exists(): Promise<boolean> {
    return false;
  }
  async snapshot(): Promise<void> {}
  async restore(): Promise<void> {}
  teardown<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    return Promise.resolve(work());
  }
}

describe('UpdateOrgUseCase', () => {
  const principal = {
    kind: 'user' as const,
    userId: 'user-1',
    orgId: 'org-1',
    capabilities: ['org.update', 'org.read'],
    isHostAdmin: false,
  };
  test('description persists on store', async () => {
    const store = new FakeStore([{ orgId: 'org-1', name: 'Org', description: '', role: 'relay' }]);
    const orgDb = new FakeOrgDb();
    const useCase = new UpdateOrgUseCase(store, orgDb);
    const updated = await useCase.execute({
      orgId: 'org-1',
      description: 'Fleet studio',
      principal,
    });
    expect(updated.description).toBe('Fleet studio');
    expect(store.get('org-1')?.description).toBe('Fleet studio');
    expect(orgDb.renamed).toEqual([]);
  });

  test('refuses a principal without org.update', async () => {
    const store = new FakeStore([{ orgId: 'org-1', name: 'Org', description: '', role: 'relay' }]);
    const useCase = new UpdateOrgUseCase(store, new FakeOrgDb());
    await expect(
      useCase.execute({
        orgId: 'org-1',
        name: 'Hijacked',
        principal: { ...principal, capabilities: ['org.read'] },
      }),
    ).rejects.toThrow('org.update capability is required');
    expect(store.get('org-1')?.name).toBe('Org');
  });
});
