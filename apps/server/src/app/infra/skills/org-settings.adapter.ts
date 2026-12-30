import { existsSync, readFileSync } from 'node:fs';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  applyOrgSettingsPatch,
  mergeOrgSettings,
  type OrgSettings,
  OrgSettingsCategoriesSchema,
  type OrgSettingsPatch,
  OrgSettingsSchema,
  splitOrgSettings,
} from '@harnesys/contracts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { OrgSettingsNotLoadedException } from '../../domain/skills/org-settings.error.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { readExecutorFor, writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { rowLocked } from '../persistence/row-lock.query.ts';

interface SettingsRow {
  general: string;
  browser: string;
  web_search: string;
  toolchain: string;
  delivery: string;
  vcs: string;
  prompt_enhancer: string;
  onboarding: string;
  auto_mode: string;
}

@Injectable()
export class OrgSettingsAdapter extends OrgSettingsPort {
  private readonly cache = new Map<string, OrgSettings>();
  private readonly versions = new Map<string, number>();
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly persistence: PersistenceProvider,
    private readonly transactions: OrgTransactionPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('org-settings');
  }

  override get(orgId: string): OrgSettings {
    const cached = this.cache.get(orgId);
    if (cached === undefined) {
      throw new OrgSettingsNotLoadedException(orgId);
    }
    return cached;
  }

  override version(orgId: string): number {
    return this.versions.get(orgId) ?? 0;
  }

  override async load(orgId: string): Promise<OrgSettings> {
    const cached = this.cache.get(orgId);
    if (cached !== undefined) {
      return cached;
    }
    const stored = await this.read(orgId);
    if (stored !== undefined) {
      this.cache.set(orgId, stored);
      this.bumpVersion(orgId);
      return stored;
    }
    const seed = this.legacySettings(orgId) ?? OrgSettingsSchema.parse({});
    await this.transactions.runInTransaction(
      orgId,
      async () => {
        await this.persistence.openOrg(orgId);
        const columns = categoriesOf(seed);
        await writeExecutorFor(orgId)
          .insertInto('org_settings')
          .values({ org_id: orgId, ...columns, updated_at: new Date().toISOString() })
          .onConflict((conflict) => conflict.column('org_id').doNothing())
          .execute();
      },
      'org settings seed',
    );
    const loaded = (await this.read(orgId)) ?? seed;
    this.cache.set(orgId, loaded);
    this.bumpVersion(orgId);
    return loaded;
  }

  override async set(orgId: string, patch: OrgSettingsPatch): Promise<OrgSettings> {
    await this.load(orgId);
    const next = await this.transactions.runInTransaction(
      orgId,
      async () => {
        const session = await this.persistence.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const row = await rowLocked(
          executor.selectFrom('org_settings').selectAll().where('org_id', '=', orgId),
          session,
        ).executeTakeFirst();
        const current = row === undefined ? OrgSettingsSchema.parse({}) : settingsOf(row);
        const merged = applyOrgSettingsPatch(current, patch);
        const columns = categoriesOf(merged);
        const updatedAt = new Date().toISOString();
        await executor
          .insertInto('org_settings')
          .values({ org_id: orgId, ...columns, updated_at: updatedAt })
          .onConflict((conflict) =>
            conflict.column('org_id').doUpdateSet({ ...columns, updated_at: updatedAt }),
          )
          .execute();
        return merged;
      },
      'org settings patch',
    );
    this.cache.set(orgId, next);
    this.bumpVersion(orgId);
    return next;
  }

  override evict(orgId: string): void {
    this.cache.delete(orgId);
    this.bumpVersion(orgId);
  }

  private bumpVersion(orgId: string): void {
    this.versions.set(orgId, (this.versions.get(orgId) ?? 0) + 1);
  }

  private async read(orgId: string): Promise<OrgSettings | undefined> {
    const session = await this.persistence.openOrg(orgId);
    const row = await readExecutorFor(orgId, session)
      .selectFrom('org_settings')
      .selectAll()
      .where('org_id', '=', orgId)
      .executeTakeFirst();
    return row === undefined ? undefined : settingsOf(row);
  }

  private legacySettings(orgId: string): OrgSettings | undefined {
    const file = this.layout.orgSettingsPath(orgId);
    if (!existsSync(file)) {
      return undefined;
    }
    try {
      return OrgSettingsSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch (error) {
      this.logger.warn(
        { orgId, file, error: error instanceof Error ? error.message : String(error) },
        'legacy org settings file is unreadable; seeding defaults',
      );
      return undefined;
    }
  }
}

function settingsOf(row: SettingsRow): OrgSettings {
  const categories = OrgSettingsCategoriesSchema.parse({
    general: JSON.parse(row.general),
    browser: JSON.parse(row.browser),
    webSearch: JSON.parse(row.web_search),
    toolchain: JSON.parse(row.toolchain),
    delivery: JSON.parse(row.delivery),
    vcs: JSON.parse(row.vcs),
    promptEnhancer: JSON.parse(row.prompt_enhancer),
    onboarding: JSON.parse(row.onboarding),
    autoMode: JSON.parse(row.auto_mode),
  });
  return mergeOrgSettings(categories);
}

function categoriesOf(settings: OrgSettings) {
  const categories = splitOrgSettings(settings);
  return {
    general: JSON.stringify(categories.general),
    browser: JSON.stringify(categories.browser),
    web_search: JSON.stringify(categories.webSearch),
    toolchain: JSON.stringify(categories.toolchain),
    delivery: JSON.stringify(categories.delivery),
    vcs: JSON.stringify(categories.vcs),
    prompt_enhancer: JSON.stringify(categories.promptEnhancer),
    onboarding: JSON.stringify(categories.onboarding),
    auto_mode: JSON.stringify(categories.autoMode),
  };
}
