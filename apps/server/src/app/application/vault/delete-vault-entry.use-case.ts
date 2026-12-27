import { ForbiddenException, Injectable } from '@harnesys/brix';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  VaultNotFoundException,
  VaultValidationException,
} from '../../domain/secret/secret.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { isValidVaultName, vaultStorageKey } from '../../domain/secret/vault-keys.ts';

export interface DeleteVaultEntryInput {
  principal: Principal;
  orgId: string;
  name: string;
}

@Injectable()
export class DeleteVaultEntryUseCase {
  constructor(private readonly secrets: SecretStorePort) {}

  async execute(input: DeleteVaultEntryInput): Promise<void> {
    if (!authorize(input.principal, 'secret.write', { orgId: input.orgId })) {
      throw new ForbiddenException('secret.write capability is required');
    }
    const name = input.name.trim();
    if (!isValidVaultName(name)) {
      throw new VaultValidationException('invalid vault entry name');
    }
    const keys = await this.secrets.listKeys(input.orgId);
    const secretKey = vaultStorageKey('secret', name);
    const varKey = vaultStorageKey('variable', name);
    let key: string | null = null;
    if (keys.includes(secretKey)) {
      key = secretKey;
    } else if (keys.includes(varKey)) {
      key = varKey;
    }
    if (!key) {
      throw new VaultNotFoundException(name);
    }
    await this.secrets.delete(input.orgId, key);
  }
}
