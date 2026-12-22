import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Logger } from '@harnesys/brix';
import {
  type AgentBundleSkillFile,
  type AgentPresetManifest,
  AgentPresetManifestSchema,
} from '@harnesys/contracts';
import { bundledPresetsPath, PRESET_ID_RE } from '../../../const.ts';
import {
  buildAgentPresetBody,
  type ParsedAgentPreset,
} from '../../domain/presets/agent-preset-format.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import type { PresetsTable } from '../persistence/schema/machine-db.ts';
import {
  runMachineTransaction,
  withMachineExecutor,
} from '../persistence/transaction/machine-transaction.store.ts';
import { toPresetRecord, toPresetValues } from './preset-rows.ts';

const SYSTEM_OWNER = 'harnesys';

export interface SystemPresetPlan {
  upserts: PresetRecord[];
  deletes: string[];
}

export interface SystemPresetSeedResult {
  upserted: number;
  deleted: number;
  purged: number;
  skipped: number;
}

export function planSystemPresets(
  bundle: PresetRecord[],
  existingSystem: readonly { id: string }[],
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
  const plan = planSystemPresets(
    bundle,
    existingRows.map((row) => ({ id: row.id })),
  );
  const now = new Date().toISOString();
  let purged = 0;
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
    const invalidIds = invalidPresetRowIds(await trx.selectFrom('presets').selectAll().execute());
    for (const id of invalidIds) {
      await trx.deleteFrom('presets').where('id', '=', id).execute();
    }
    purged = invalidIds.length;
  });
  return {
    upserted: plan.upserts.length,
    deleted: plan.deletes.length,
    purged,
    skipped: 0,
  };
}

export function invalidPresetRowIds(rows: readonly PresetsTable[]): string[] {
  return rows
    .filter((row) => {
      try {
        toPresetRecord(row);
        return false;
      } catch {
        return true;
      }
    })
    .map((row) => row.id);
}

export function readBundledPresets(log: Logger): PresetRecord[] {
  const records: PresetRecord[] = [];
  for (const name of listAgentPresetDirs(bundledPresetsPath('agents'))) {
    const record = readAgentAsset(name, log);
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
  const manifest = readManifest(join(dir, 'preset.json'));
  if (manifest === null) {
    log.warn({ path: dir }, 'system agent preset skipped: preset.json is missing or invalid');
    return null;
  }
  if (manifest.slug !== name) {
    log.warn(
      { path: dir, slug: manifest.slug },
      'system agent preset skipped: folder name does not match manifest slug',
    );
    return null;
  }
  const filesBySkill = readSkillFiles(join(dir, 'skills'));
  let parsed: ParsedAgentPreset;
  try {
    const body = buildAgentPresetBody(manifest, filesBySkill);
    parsed = {
      slug: manifest.slug,
      version: manifest.version,
      name: manifest.agent.name,
      description: manifest.description ?? null,
      author: manifest.author ?? null,
      tags: manifest.tags,
      body,
    };
  } catch (error) {
    log.warn({ path: dir, error }, 'system agent preset skipped: invalid preset body');
    return null;
  }
  return {
    id: `${SYSTEM_OWNER}/${name}`,
    kind: 'agent',
    origin: 'system',
    version: parsed.version,
    name: parsed.name,
    description: parsed.description,
    body: parsed.body,
    author: parsed.author,
    installedFrom: null,
    tags: parsed.tags,
    createdAt: '',
    updatedAt: '',
  };
}

function readManifest(path: string): AgentPresetManifest | null {
  try {
    const parsed = AgentPresetManifestSchema.safeParse(JSON.parse(readFileSync(path, 'utf8')));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

function readSkillFiles(dir: string): Map<string, AgentBundleSkillFile[]> {
  const bySkill = new Map<string, AgentBundleSkillFile[]>();
  if (!existsSync(dir)) {
    return bySkill;
  }
  for (const skillEntry of readdirSync(dir, { withFileTypes: true })) {
    if (!skillEntry.isDirectory()) {
      continue;
    }
    const files: AgentBundleSkillFile[] = [];
    walkSkillDir(join(dir, skillEntry.name), '', files);
    if (files.length > 0) {
      bySkill.set(skillEntry.name, files);
    }
  }
  return bySkill;
}

function walkSkillDir(absDir: string, prefix: string, files: AgentBundleSkillFile[]): void {
  for (const entry of readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
    a.name.localeCompare(b.name),
  )) {
    if (entry.name === '.DS_Store') {
      continue;
    }
    const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
    if (entry.isDirectory()) {
      walkSkillDir(join(absDir, entry.name), rel, files);
    } else if (entry.isFile()) {
      files.push({ path: rel, content: readFileSync(join(absDir, entry.name), 'utf8') });
    }
  }
}

export function toExistingSystemRecord(row: PresetsTable): PresetRecord {
  try {
    return toPresetRecord(row);
  } catch {
    return {
      id: row.id,
      kind: row.kind === 'board' ? 'board' : 'agent',
      origin: 'system',
      version: row.version,
      name: row.name,
      description: row.description,
      body: {
        agent: {
          name: row.name,
          role: 'unknown',
          instructions: '',
          config: {},
          hooks: [],
          skills: [],
          mcpServers: [],
          enabledPlugins: {},
          sources: [],
          secretNames: [],
          subagents: [],
        },
        skills: [],
        mcpServers: [],
      },
      author: row.author,
      installedFrom: row.installed_from,
      tags: [],
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    };
  }
}
