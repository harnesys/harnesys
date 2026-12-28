import { Configuration, Injectable, type ModuleInitHook } from '@harnesys/brix';
import type { AppConfig } from '../../../config.schema.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import {
  SecretLockedException,
  SecretValueTooLargeException,
} from '../../domain/secret/secret.error.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { conflictColumns } from '../persistence/org-sql.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { loadOrCreateMasterKey, type SecretKeyMaterial } from './master-key.ts';

const MAX_SECRET_VALUE_BYTES = 64 * 1024;

@Injectable()
export class SecretStoreAdapter extends SecretStorePort implements ModuleInitHook {
  private masterKey: SecretKeyMaterial | null = null;
  private readonly masterKeyFromConfig: string;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly provider: PersistenceProvider,
    @Configuration() config: AppConfig,
  ) {
    super();
    this.masterKeyFromConfig = config.harnesys.masterKey;
  }

  onModuleInit(): void {
    this.requireKey();
  }

  async get(orgId: string, key: string): Promise<string | null> {
    const raw = this.requireKey();
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('secrets')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('key', '=', key)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    const cryptoKey = await importKey(raw);
    try {
      const plain = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: asBuffer(row.iv), additionalData: Buffer.from(key) },
        cryptoKey,
        concat(asBuffer(row.ciphertext), asBuffer(row.tag)),
      );
      return new TextDecoder().decode(plain);
    } catch {
      throw new SecretLockedException();
    }
  }

  async set(orgId: string, key: string, value: string): Promise<void> {
    if (Buffer.byteLength(value, 'utf8') > MAX_SECRET_VALUE_BYTES) {
      throw new SecretValueTooLargeException(MAX_SECRET_VALUE_BYTES);
    }
    const raw = this.requireKey();
    const cryptoKey = await importKey(raw);
    const iv = crypto.getRandomValues(new Uint8Array(new ArrayBuffer(12)));
    const data = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: Buffer.from(key), tagLength: 128 },
      cryptoKey,
      new TextEncoder().encode(value),
    );
    const bytes = new Uint8Array(data);
    const ciphertext = bytes.slice(0, bytes.length - 16);
    const tag = bytes.slice(bytes.length - 16);
    const now = new Date().toISOString();
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        const session = await this.provider.openOrg(orgId);
        const values = {
          org_id: orgId,
          key,
          ciphertext: Buffer.from(ciphertext),
          iv: Buffer.from(iv),
          tag: Buffer.from(tag),
          key_version: 1,
          created_at: now,
          updated_at: now,
        };
        await writeExecutorFor(orgId)
          .insertInto('secrets')
          .values(values)
          .onConflict((conflict) =>
            conflict.columns(conflictColumns(session, ['key'] as const)).doUpdateSet({
              ciphertext: values.ciphertext,
              iv: values.iv,
              tag: values.tag,
              updated_at: now,
            }),
          )
          .execute();
      },
      'secret put',
    );
  }

  async delete(orgId: string, key: string): Promise<void> {
    this.requireKey();
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .deleteFrom('secrets')
          .where('org_id', '=', orgId)
          .where('key', '=', key)
          .execute();
      },
      'secret delete',
    );
  }

  async listKeys(orgId: string): Promise<string[]> {
    this.requireKey();
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('secrets')
      .select('key')
      .where('org_id', '=', orgId)
      .execute();
    return rows.map((row) => row.key);
  }

  private requireKey(): SecretKeyMaterial {
    if (!this.masterKey) {
      this.layout.ensureHome();
      this.masterKey = loadOrCreateMasterKey(this.layout.home(), {
        masterKey: this.masterKeyFromConfig,
      });
    }
    return this.masterKey;
  }
}

function importKey(raw: SecretKeyMaterial): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', raw, 'AES-GCM', false, ['encrypt', 'decrypt']);
}

function asBuffer(value: Uint8Array): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(value.length));
  out.set(value);
  return out;
}

function concat(a: Uint8Array<ArrayBuffer>, b: Uint8Array<ArrayBuffer>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(new ArrayBuffer(a.length + b.length));
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}
