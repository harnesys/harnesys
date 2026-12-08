import { Injectable } from '@harnesys/brix';
import type { ModeOpPermissions, ModeToolExposure, PackAssignmentBody } from '@harnesys/contracts';
import { type Kysely, type Selectable, type Transaction } from 'kysely';
import { builtinModePresetSeed } from '../../domain/mode-presets/builtin-mode-presets.ts';
import {
  ModePresetConflictException,
  ModePresetNotFoundException,
  ModePresetValidationException,
} from '../../domain/mode-presets/mode-preset.error.ts';
import type {
  ModePresetInsert,
  ModePresetPatch,
  ModePresetRecord,
} from '../../domain/mode-presets/mode-preset.ts';
import { ModePresetRegistryPort } from '../../domain/mode-presets/mode-preset-registry.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { isUniqueViolation } from '../persistence/db-constraint.ts';
import { type OrgSession, PersistenceProvider } from '../persistence/persistence-provider.ts';
import type { ModePresetsTable, OrgDB } from '../persistence/schema/org-db.ts';

type OrgExecutor = Kysely<OrgDB> | Transaction<OrgDB>;
type ModePresetRow = Selectable<ModePresetsTable>;

@Injectable()
export class ModePresetRegistryAdapter extends ModePresetRegistryPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  private readExecutor(orgId: string, session: OrgSession): OrgExecutor {
    return kyselyExecutorFor(orgId, session);
  }

  async list(orgId: string): Promise<ModePresetRecord[]> {
    await this.ensureSeeded(orgId);
    const session = await this.provider.openOrg(orgId);
    const rows = await this.readExecutor(orgId, session)
      .selectFrom('mode_presets')
      .selectAll()
      .where('org_id', '=', orgId)
      .execute();
    return rows.map(toRecord);
  }

  async findById(orgId: string, id: string): Promise<ModePresetRecord | undefined> {
    await this.ensureSeeded(orgId);
    const session = await this.provider.openOrg(orgId);
    const row = await this.readExecutor(orgId, session)
      .selectFrom('mode_presets')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('id', '=', id)
      .executeTakeFirst();
    return row === undefined ? undefined : toRecord(row);
  }

  async insert(rec: ModePresetInsert): Promise<ModePresetRecord> {
    try {
      return await orgTransactions().runInTransaction(
        rec.orgId,
        async () => {
          await this.provider.openOrg(rec.orgId);
          const row = await writeExecutorFor(rec.orgId)
            .insertInto('mode_presets')
            .values(toInsert(rec))
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new Error(`mode preset ${rec.id} was not stored`);
          }
          return toRecord(row);
        },
        'mode preset insert',
      );
    } catch (err) {
      throw mapModePresetError(err);
    }
  }

  async update(orgId: string, id: string, patch: ModePresetPatch): Promise<ModePresetRecord> {
    try {
      return await orgTransactions().runInTransaction(
        orgId,
        async () => {
          await this.provider.openOrg(orgId);
          const row = await writeExecutorFor(orgId)
            .updateTable('mode_presets')
            .set(updateSet(patch))
            .where('org_id', '=', orgId)
            .where('id', '=', id)
            .returningAll()
            .executeTakeFirst();
          if (row === undefined) {
            throw new ModePresetNotFoundException(id);
          }
          return toRecord(row);
        },
        'mode preset update',
      );
    } catch (err) {
      throw mapModePresetError(err);
    }
  }

  async delete(orgId: string, id: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const row = await writeExecutorFor(orgId)
          .deleteFrom('mode_presets')
          .where('org_id', '=', orgId)
          .where('id', '=', id)
          .returning('id')
          .executeTakeFirst();
        if (row === undefined) {
          throw new ModePresetNotFoundException(id);
        }
      },
      'mode preset delete',
    );
  }

  async ensureSeeded(orgId: string): Promise<void> {
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const executor = writeExecutorFor(orgId);
        const existing = await executor
          .selectFrom('mode_presets')
          .select('id')
          .where('org_id', '=', orgId)
          .limit(1)
          .executeTakeFirst();
        if (existing !== undefined) {
          return;
        }
        const now = new Date().toISOString();
        for (const seed of builtinModePresetSeed()) {
          await executor
            .insertInto('mode_presets')
            .values(
              toInsert({
                orgId,
                id: seed.id,
                name: seed.name,
                description: seed.description,
                instructions: seed.instructions ?? '',
                skills: seed.skills ?? [],
                ...(seed.tools !== undefined ? { tools: seed.tools } : {}),
                packs: seed.packs ?? {},
                permissions: seed.permissions ?? {},
                builtin: true,
                installedByDefault: seed.installedByDefault,
                createdAt: now,
                updatedAt: now,
              }),
            )
            .onConflict((oc) => oc.doNothing())
            .execute();
        }
      },
      'mode preset seed',
    );
  }
}

function updateSet(patch: ModePresetPatch) {
  return {
    updated_at: patch.updatedAt,
    ...(patch.name !== undefined ? { name: patch.name } : {}),
    ...(patch.description !== undefined ? { description: patch.description } : {}),
    ...(patch.instructions !== undefined ? { instructions: patch.instructions } : {}),
    ...(patch.skills !== undefined ? { skills_json: JSON.stringify(patch.skills) } : {}),
    ...(patch.tools !== undefined ? { tools_json: JSON.stringify(patch.tools) } : {}),
    ...(patch.packs !== undefined ? { packs_json: JSON.stringify(patch.packs) } : {}),
    ...(patch.disabledTools !== undefined
      ? { disabled_tools_json: JSON.stringify(patch.disabledTools) }
      : {}),
    ...(patch.exposure !== undefined ? { exposure_json: JSON.stringify(patch.exposure) } : {}),
    ...(patch.permissions !== undefined
      ? { permissions_json: JSON.stringify(patch.permissions) }
      : {}),
    ...(patch.installedByDefault !== undefined
      ? { installed_by_default: patch.installedByDefault ? 1 : 0 }
      : {}),
  };
}

function toRecord(row: ModePresetRow): ModePresetRecord {
  const tools = parseTools(row.tools_json);
  return {
    orgId: row.org_id,
    id: row.id,
    name: row.name,
    description: row.description,
    instructions: row.instructions,
    skills: parseJsonArray(row.skills_json),
    ...(tools !== undefined ? { tools } : {}),
    packs: parseJsonRecord(row.packs_json),
    disabledTools: parseStringArray(row.disabled_tools_json),
    exposure: parseExposureMap(row.exposure_json),
    permissions: parseJsonPermissions(row.permissions_json),
    builtin: row.builtin === 1,
    installedByDefault: row.installed_by_default === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function toInsert(rec: ModePresetRecord | ModePresetInsert) {
  return {
    org_id: rec.orgId,
    id: rec.id,
    name: rec.name,
    description: rec.description,
    instructions: rec.instructions,
    skills_json: JSON.stringify(rec.skills),
    tools_json: JSON.stringify(rec.tools ?? null),
    packs_json: JSON.stringify(rec.packs),
    disabled_tools_json: JSON.stringify(rec.disabledTools ?? []),
    exposure_json: JSON.stringify(rec.exposure ?? {}),
    permissions_json: JSON.stringify(rec.permissions),
    builtin: rec.builtin ? 1 : 0,
    installed_by_default: rec.installedByDefault ? 1 : 0,
    created_at: rec.createdAt,
    updated_at: rec.updatedAt,
  };
}

function mapModePresetError(err: unknown): never {
  if (err instanceof ModePresetNotFoundException || err instanceof ModePresetConflictException) {
    throw err;
  }
  if (isUniqueViolation(err)) {
    throw new ModePresetConflictException('mode preset id or name taken');
  }
  if (err instanceof Error) {
    throw new ModePresetValidationException(err.message);
  }
  throw err;
}

function parseTools(raw: string): string[] | undefined {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null) {
      return undefined;
    }
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : undefined;
  } catch {
    return undefined;
  }
}

function parseJsonArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function parseJsonRecord(raw: string): Record<string, PackAssignmentBody> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as Record<string, PackAssignmentBody>;
  } catch {
    return {};
  }
}

function parseJsonPermissions(raw: string): ModeOpPermissions {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    return parsed as ModeOpPermissions;
  } catch {
    return {};
  }
}

function parseStringArray(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : [];
  } catch {
    return [];
  }
}

function parseExposureMap(raw: string): Record<string, ModeToolExposure> {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return {};
    }
    const out: Record<string, ModeToolExposure> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (value === 'direct' || value === 'deferred') {
        out[key] = value;
      }
    }
    return out;
  } catch {
    return {};
  }
}
