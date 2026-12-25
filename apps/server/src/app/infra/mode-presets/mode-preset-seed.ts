import {
  type BuiltinModePresetSeed,
  builtinModePresetSeed,
} from '../../domain/mode-presets/builtin-mode-presets.ts';
import type { ModePresetRecord } from '../../domain/mode-presets/mode-preset.ts';
import type { OrgExecutor } from '../org-sqlite/org-executor.ts';

interface ExistingPresetRow {
  id: string;
  builtin: number;
}

export async function seedBuiltinModePresets(input: {
  orgId: string;
  executor: OrgExecutor;
  now: string;
}): Promise<void> {
  const seeds = builtinModePresetSeed();
  const seedIds = new Set(seeds.map((seed) => seed.id));
  const existing = await input.executor
    .selectFrom('mode_presets')
    .select(['id', 'builtin'])
    .where('org_id', '=', input.orgId)
    .execute();
  const existingById = new Map(existing.map((row) => [row.id, row]));
  await deleteStaleBuiltins(input.executor, input.orgId, existing, seedIds);
  for (const seed of seeds) {
    const current = existingById.get(seed.id);
    if (current !== undefined && current.builtin !== 1) {
      continue;
    }
    await upsertBuiltin({
      executor: input.executor,
      orgId: input.orgId,
      seed,
      current,
      now: input.now,
    });
  }
}

async function deleteStaleBuiltins(
  executor: OrgExecutor,
  orgId: string,
  existing: readonly ExistingPresetRow[],
  seedIds: ReadonlySet<string>,
): Promise<void> {
  for (const stale of existing) {
    if (stale.builtin !== 1 || seedIds.has(stale.id)) {
      continue;
    }
    await executor
      .deleteFrom('mode_presets')
      .where('org_id', '=', orgId)
      .where('id', '=', stale.id)
      .execute();
  }
}

async function upsertBuiltin(input: {
  executor: OrgExecutor;
  orgId: string;
  seed: BuiltinModePresetSeed;
  current: ExistingPresetRow | undefined;
  now: string;
}): Promise<void> {
  const { executor, orgId, seed, current, now } = input;
  const record = seedRecord(orgId, seed, now);
  if (current === undefined) {
    await executor.insertInto('mode_presets').values(insertValues(record)).execute();
    return;
  }
  await executor
    .updateTable('mode_presets')
    .set({
      name: record.name,
      description: record.description,
      instructions: record.instructions,
      skills_json: JSON.stringify(record.skills),
      tools_json: JSON.stringify(record.tools ?? null),
      packs_json: JSON.stringify(record.packs),
      permissions_json: JSON.stringify(record.permissions),
      updated_at: now,
    })
    .where('org_id', '=', orgId)
    .where('id', '=', seed.id)
    .where('builtin', '=', 1)
    .execute();
}

function seedRecord(orgId: string, seed: BuiltinModePresetSeed, now: string): ModePresetRecord {
  return {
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
  };
}

function insertValues(rec: ModePresetRecord) {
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
