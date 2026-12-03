import { describe, expect, test } from 'bun:test';
import { OrgTransactionPort } from '../../../domain/persistence/org-transaction.port.ts';
import { FakeTransactions } from '../addons.fakes.stores.ts';
import {
  FakeAudit,
  FakeEvents,
  FakeSecrets,
  InMemoryCatalog,
  InMemoryOrgAddons,
  NullLogger,
  testManifest,
} from '../addons.fakes.ts';
import { SetConfigUseCase } from './set-config.use-case.ts';

const ACTOR = { kind: 'user' as const, id: 'admin' };

class RollingBackTransactions extends OrgTransactionPort {
  constructor(private readonly addons: InMemoryOrgAddons) {
    super();
  }

  async runInTransaction<T>(_orgId: string, work: () => T | Promise<T>): Promise<T> {
    const snapshot = new Map(this.addons.rows);
    try {
      return await work();
    } catch (error) {
      this.addons.rows = snapshot;
      throw error;
    }
  }

  afterCommit(): void {}
}

class FailingSecrets extends FakeSecrets {
  override async set(): Promise<void> {
    throw new Error('vault unavailable');
  }
}

interface BuildOptions {
  secrets?: FakeSecrets;
  transactions?: (addons: InMemoryOrgAddons) => OrgTransactionPort;
}

function build(options: BuildOptions = {}) {
  const { pkg } = testManifest({
    contributions: [
      {
        id: 'settings',
        family: 'config',
        descriptor: {
          fields: [
            { key: 'token', label: 'Token', type: 'secret', required: true },
            { key: 'region', label: 'Region', type: 'text', required: false },
          ],
        },
      },
    ],
  });
  const catalog = new InMemoryCatalog();
  catalog.packages.set(`acme.tool@1.0.0`, pkg);
  const orgAddons = new InMemoryOrgAddons();
  void orgAddons.upsert({
    orgId: 'org1',
    addonId: 'acme.tool',
    version: '1.0.0',
    enabled: true,
    grantsJson: '[]',
    grantsDigest: 'd',
    configJson: '{}',
    health: 'stopped',
    lastError: null,
    createdAt: 't0',
    updatedAt: 't0',
  });
  const secrets = options.secrets ?? new FakeSecrets();
  const events = new FakeEvents();
  const transactions = options.transactions?.(orgAddons) ?? new FakeTransactions();
  const setConfig = new SetConfigUseCase(
    catalog,
    orgAddons,
    secrets,
    events,
    new FakeAudit(),
    transactions,
    new NullLogger(),
  );
  return { setConfig, orgAddons, secrets, events };
}

describe('SetConfigUseCase', () => {
  test('splits secret values into SecretStorePort and keeps nonsensitive in config_json', async () => {
    const { setConfig, orgAddons, secrets } = build();
    await setConfig.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      values: { token: 's3cret', region: 'eu' },
      actor: ACTOR,
    });
    expect(await secrets.get('org1', 'addon:org1:acme.tool:token')).toBe('s3cret');
    const config = JSON.parse((await orgAddons.find('org1', 'acme.tool'))?.configJson ?? '{}');
    expect(config).toEqual({ region: 'eu' });
  });

  test('a secret write failure rolls back the config change', async () => {
    const secrets = new FailingSecrets();
    const { setConfig, orgAddons, events } = build({
      secrets,
      transactions: (addons) => new RollingBackTransactions(addons),
    });
    await expect(
      setConfig.execute({
        orgId: 'org1',
        addonId: 'acme.tool',
        values: { token: 's3cret', region: 'eu' },
        actor: ACTOR,
      }),
    ).rejects.toThrow('vault unavailable');
    const row = await orgAddons.find('org1', 'acme.tool');
    expect(JSON.parse(row?.configJson ?? '{}')).toEqual({});
    expect(await secrets.get('org1', 'addon:org1:acme.tool:token')).toBeNull();
    expect(events.published).toEqual([]);
  });

  test('publishes config.changed without restart', async () => {
    const { setConfig, events } = build();
    await setConfig.execute({
      orgId: 'org1',
      addonId: 'acme.tool',
      values: { region: 'us' },
      actor: ACTOR,
    });
    expect(events.published.map((entry) => entry.name)).toEqual(['platform:config:changed']);
  });
});
