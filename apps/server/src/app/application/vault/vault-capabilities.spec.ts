import { describe, expect, test } from 'bun:test';
import { ForbiddenException } from '@harnesys/brix';
import type { Principal } from '../../domain/identity/principal.ts';
import { ROLE_PRESETS } from '../../domain/identity/role-presets.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { DeleteVaultEntryUseCase } from './delete-vault-entry.use-case.ts';
import { ListVaultEntriesUseCase } from './list-vault-entries.use-case.ts';
import { PutVaultEntryUseCase } from './put-vault-entry.use-case.ts';

const ORG_ID = '11111111-1111-4111-8111-111111111111';

function principal(role: keyof typeof ROLE_PRESETS): Principal {
  return {
    kind: 'user',
    userId: 'u-1',
    orgId: ORG_ID,
    capabilities: [...ROLE_PRESETS[role]],
    isHostAdmin: false,
  };
}

class MemorySecrets extends SecretStorePort {
  readonly values = new Map<string, string>();
  async listKeys(orgId: string): Promise<string[]> {
    return [...this.values.keys()]
      .filter((key) => key.startsWith(`${orgId}:`))
      .map((key) => key.slice(orgId.length + 1));
  }
  async get(orgId: string, key: string): Promise<string | null> {
    return this.values.get(`${orgId}:${key}`) ?? null;
  }
  async set(orgId: string, key: string, value: string): Promise<void> {
    this.values.set(`${orgId}:${key}`, value);
  }
  async delete(orgId: string, key: string): Promise<void> {
    this.values.delete(`${orgId}:${key}`);
  }
}

describe('vault capability checks', () => {
  test('reads require secret.read and writes require secret.write', async () => {
    const secrets = new MemorySecrets();
    const put = new PutVaultEntryUseCase(secrets);
    const list = new ListVaultEntriesUseCase(secrets);
    const remove = new DeleteVaultEntryUseCase(secrets);

    await expect(list.execute(ORG_ID, principal('operator'))).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      put.execute({
        principal: principal('viewer'),
        orgId: ORG_ID,
        name: 'KEY',
        kind: 'secret',
        value: 'v',
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    const owner = principal('owner');
    await put.execute({ principal: owner, orgId: ORG_ID, name: 'KEY', kind: 'secret', value: 'v' });
    expect((await list.execute(ORG_ID, owner)).items.map((item) => item.name)).toEqual(['KEY']);
    await remove.execute({ principal: owner, orgId: ORG_ID, name: 'KEY' });
    expect((await list.execute(ORG_ID, owner)).items).toEqual([]);
  });
});
