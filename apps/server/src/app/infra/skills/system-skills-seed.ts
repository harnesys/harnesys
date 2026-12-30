import { createHash } from 'node:crypto';
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';

export interface SeedSkillEntry {
  bundledHash: string;
  seededAt: string;
  restoredAt?: string;
}

export interface SeedMarker {
  appVersion: string;
  seededAt: string;
  skills: Record<string, SeedSkillEntry>;
}

export interface SeedResult {
  synced: string[];
  unchanged: string[];
  added: string[];
  removed: string[];
  /** Installed copies that differ from the bundle and were left for Reset to bundled. */
  drifted: string[];
}

export const SEED_MARKER_FILE = '.harnesys-seed.json';

export function sha256File(path: string): string {
  return createHash('sha256').update(readFileSync(path)).digest('hex');
}

function listSkillFiles(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string, prefix: string): void => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const rel = prefix === '' ? entry.name : `${prefix}/${entry.name}`;
      if (entry.isDirectory()) {
        walk(join(dir, entry.name), rel);
      } else if (entry.isFile()) {
        files.push(rel);
      }
    }
  };
  walk(root, '');
  return files;
}

export function sha256SkillDir(dir: string): string {
  const hash = createHash('sha256');
  for (const rel of listSkillFiles(dir)) {
    hash.update(rel);
    hash.update('\0');
    hash.update(readFileSync(join(dir, rel)));
    hash.update('\0');
  }
  return hash.digest('hex');
}

export function readSeedMarker(targetDir: string): SeedMarker | undefined {
  try {
    const raw = readFileSync(join(targetDir, SEED_MARKER_FILE), 'utf8');
    return JSON.parse(raw) as SeedMarker;
  } catch {
    return undefined;
  }
}

export function writeSeedMarker(targetDir: string, marker: SeedMarker): void {
  mkdirSync(targetDir, { recursive: true });
  writeFileSync(join(targetDir, SEED_MARKER_FILE), `${JSON.stringify(marker, null, 2)}\n`);
}

export function bundledSkillNames(bundledRoot: string): string[] {
  const bundledDir = join(bundledRoot, 'skills');
  if (!existsSync(bundledDir)) {
    return [];
  }
  return readdirSync(bundledDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(bundledDir, entry.name, 'SKILL.md')))
    .map((entry) => entry.name)
    .sort();
}

export function systemSkillUpdateAvailable(dir: string, marker: SeedMarker, name: string): boolean {
  const entry = marker.skills[name];
  if (!entry) {
    return true;
  }
  const skillDir = join(dir, name);
  if (!existsSync(join(skillDir, 'SKILL.md'))) {
    return true;
  }
  return sha256SkillDir(skillDir) !== entry.bundledHash;
}

function syncBundledSkill(input: {
  source: string;
  dest: string;
  entry: SeedSkillEntry | undefined;
  now: string;
}): {
  state: 'unchanged' | 'drifted' | 'added' | 'synced';
  marker: SeedSkillEntry;
} {
  const { source, dest, entry, now } = input;
  const bundledHash = sha256SkillDir(source);
  const marker: SeedSkillEntry = {
    bundledHash,
    seededAt: entry?.seededAt ?? now,
    ...(entry?.restoredAt !== undefined ? { restoredAt: entry.restoredAt } : {}),
  };
  if (existsSync(join(dest, 'SKILL.md'))) {
    const installedHash = sha256SkillDir(dest);
    if (installedHash === bundledHash) {
      return { state: 'unchanged', marker };
    }
    if (entry !== undefined && installedHash === entry.bundledHash) {
      // The installed copy is the untouched previous bundle: sync the new bundle
      // automatically so app updates reach loaded skills after a restart.
      rmSync(dest, { recursive: true, force: true });
      cpSync(source, dest, { recursive: true });
      return { state: 'synced', marker };
    }
    // Keep local edits: the UI marks them updateAvailable and the owner restores
    // the bundle explicitly with Reset to bundled.
    return { state: 'drifted', marker };
  }
  cpSync(source, dest, { recursive: true });
  return { state: entry === undefined ? 'added' : 'synced', marker };
}

export function seedSystemSkills(opts: {
  bundledRoot: string;
  targetDir: string;
  appVersion: string;
}): SeedResult {
  const bundledDir = join(opts.bundledRoot, 'skills');
  const previous = readSeedMarker(opts.targetDir);
  const now = new Date().toISOString();
  const synced: string[] = [];
  const unchanged: string[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const drifted: string[] = [];
  const skills: Record<string, SeedSkillEntry> = {};
  mkdirSync(opts.targetDir, { recursive: true });
  for (const name of bundledSkillNames(opts.bundledRoot)) {
    const result = syncBundledSkill({
      source: join(bundledDir, name),
      dest: join(opts.targetDir, name),
      entry: previous?.skills[name],
      now,
    });
    if (result.state === 'unchanged') {
      unchanged.push(name);
    } else if (result.state === 'drifted') {
      drifted.push(name);
    } else if (result.state === 'added') {
      added.push(name);
    } else {
      synced.push(name);
    }
    skills[name] = result.marker;
  }
  for (const name of Object.keys(previous?.skills ?? {})) {
    if (skills[name] !== undefined) {
      continue;
    }
    rmSync(join(opts.targetDir, name), { recursive: true, force: true });
    removed.push(name);
  }
  writeSeedMarker(opts.targetDir, {
    appVersion: opts.appVersion,
    seededAt: now,
    skills,
  });
  return { synced, unchanged, added, removed, drifted };
}
