import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from '@harnesys/brix';
import {
  type AgentPresetBody,
  AgentPresetBodySchema,
  type PresetKind,
  type TeamPresetBody,
  TeamPresetBodySchema,
} from '@harnesys/contracts';
import { z } from 'zod';
import { bundledAssetsRoot, bundledPresetsPath, PRESET_ID_RE } from '../../../const.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import type { PresetsTable } from '../persistence/schema/machine-db.ts';
import {
  runMachineTransaction,
  withMachineExecutor,
} from '../persistence/transaction/machine-transaction.store.ts';
import { toPresetRecord, toPresetValues } from './preset-rows.ts';

const SYSTEM_OWNER = 'harnesys';
const SYSTEM_VERSION = '1.0.0';

const agentAssetSchema = AgentPresetBodySchema.extend({
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
}).strict();

const teamAssetSchema = TeamPresetBodySchema.extend({
  name: z.string().trim().min(1),
  description: z.string().optional(),
  tags: z.array(z.string()).optional(),
});

export interface SystemPresetPlan {
  upserts: PresetRecord[];
  deletes: string[];
}

export interface SystemPresetSeedResult {
  upserted: number;
  deleted: number;
  skipped: number;
}

export function planSystemPresets(
  bundle: PresetRecord[],
  existingSystem: PresetRecord[],
): SystemPresetPlan {
  const bundleIds = new Set(bundle.map((record) => record.id));
  return {
    upserts: [...bundle],
    deletes: existingSystem
      .filter((record) => !bundleIds.has(record.id))
      .map((record) => record.id),
  };
}

export async function systemPresetsSeed(opts: {
  machine: MachinePersistenceProvider;
  log: Logger;
}): Promise<SystemPresetSeedResult> {
  const bundle = readBundledPresets(opts.log);
  const existingRows = await withMachineExecutor(opts.machine, (executor) =>
    executor.selectFrom('presets').selectAll().where('origin', '=', 'system').execute(),
  );
  const plan = planSystemPresets(bundle, existingRows.map(toExistingRecord));
  const now = new Date().toISOString();
  await runMachineTransaction(opts.machine, async (trx) => {
    for (const record of plan.upserts) {
      const existing = await trx
        .selectFrom('presets')
        .selectAll()
        .where('id', '=', record.id)
        .executeTakeFirst();
      const values = toPresetValues({
        ...record,
        origin: 'system',
        version: SYSTEM_VERSION,
        installedFrom: null,
        createdAt: existing?.created_at ?? now,
        updatedAt: now,
      });
      await trx
        .insertInto('presets')
        .values(values)
        .onConflict((conflict) =>
          conflict.column('id').doUpdateSet({
            kind: values.kind,
            origin: values.origin,
            version: values.version,
            name: values.name,
            description: values.description,
            body: values.body,
            author: values.author,
            installed_from: values.installed_from,
            tags: values.tags,
            updated_at: values.updated_at,
          }),
        )
        .execute();
    }
    for (const id of plan.deletes) {
      await trx.deleteFrom('presets').where('id', '=', id).execute();
    }
  });
  return { upserted: plan.upserts.length, deleted: plan.deletes.length, skipped: 0 };
}

export function readBundledPresets(log: Logger): PresetRecord[] {
  const records: PresetRecord[] = [];
  for (const name of listAgentPresetDirs(bundledPresetsPath('agents'))) {
    const record = readAgentAsset(name, log);
    if (record !== null) {
      records.push(record);
    }
  }
  for (const file of listTeamAssetFiles(join(bundledAssetsRoot(), 'presets', 'teams'))) {
    const record = readTeamAsset(file, log);
    if (record !== null) {
      records.push(record);
    }
  }
  return records;
}

function listAgentPresetDirs(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .filter((entry) => PRESET_ID_RE.test(entry.name))
    .map((entry) => entry.name)
    .sort();
}

function readAgentAsset(name: string, log: Logger): PresetRecord | null {
  const dir = join(bundledPresetsPath('agents'), name);
  const config = readJson(join(dir, 'config.json'));
  const instructions = readText(join(dir, 'instructions.md'));
  if (config === null || instructions === null) {
    log.warn({ path: dir }, 'system agent preset skipped');
    return null;
  }
  const parsed = agentAssetSchema.safeParse({ ...config, instructions });
  if (!parsed.success) {
    log.warn({ path: dir, issues: parsed.error.issues }, 'system agent preset skipped');
    return null;
  }
  const { description, tags, ...body } = parsed.data;
  return {
    id: `${SYSTEM_OWNER}/${name}`,
    kind: 'agent',
    origin: 'system',
    version: SYSTEM_VERSION,
    name: body.name,
    description: description ?? null,
    body: body as AgentPresetBody,
    author: null,
    installedFrom: null,
    tags: tags ?? [],
    createdAt: '',
    updatedAt: '',
  };
}

function listTeamAssetFiles(dir: string): string[] {
  if (!existsSync(dir)) {
    return [];
  }
  return readdirSync(dir)
    .filter((name) => name.endsWith('.json'))
    .filter((name) => PRESET_ID_RE.test(name.slice(0, -'.json'.length)))
    .sort();
}

function readTeamAsset(file: string, log: Logger): PresetRecord | null {
  const path = join(bundledAssetsRoot(), 'presets', 'teams', file);
  const parsed = teamAssetSchema.safeParse(readJson(path));
  if (!parsed.success) {
    log.warn({ path, issues: parsed.error.issues }, 'system team preset skipped');
    return null;
  }
  const { name, description, tags, ...body } = parsed.data;
  return {
    id: `${SYSTEM_OWNER}/${stemOf(file)}`,
    kind: 'team',
    origin: 'system',
    version: SYSTEM_VERSION,
    name,
    description: description ?? null,
    body: body as TeamPresetBody,
    author: null,
    installedFrom: null,
    tags: tags ?? [],
    createdAt: '',
    updatedAt: '',
  };
}

function readJson(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
}

function readText(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}

function stemOf(file: string): string {
  return file.slice(0, -'.json'.length);
}

function toExistingRecord(row: PresetsTable): PresetRecord {
  try {
    return toPresetRecord(row);
  } catch {
    const kind: PresetKind = presetKindOfRow(row.kind);
    return {
      id: row.id,
      kind,
      origin: 'system',
      version: row.version,
      name: row.name,
      description: row.description,
      body: { name: row.name, role: 'unknown', instructions: 'unknown' },
      author: row.author,
      installedFrom: row.installed_from,
      tags: [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}

function presetKindOfRow(kind: string): PresetKind {
  if (kind === 'team') {
    return 'team';
  }
  if (kind === 'board') {
    return 'board';
  }
  return 'agent';
}
