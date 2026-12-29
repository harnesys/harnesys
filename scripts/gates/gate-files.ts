import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, type Dirent } from 'node:fs';
import { join, relative, sep } from 'node:path';
import type { GateDefinition, InputSpec } from './gate-types.ts';

const IGNORED_DIRS = new Set([
  'node_modules',
  'dist',
  'out',
  'build',
  'coverage',
  'temp',
  'tmp',
  'target',
  '.git',
  '.cache',
  '.turbo',
  '.next',
  '.worktrees',
  '.superpowers',
]);

const IGNORED_FILES = new Set(['.DS_Store']);

export interface RepoIndex {
  readonly root: string;
  readonly files: readonly string[];
  readonly fileSet: ReadonlySet<string>;
}

const toPosix = (path: string) => path.split(sep).join('/');

export const createRepoIndex = (root: string): RepoIndex => {
  const files: string[] = [];
  const walk = (absDir: string) => {
    let entries: Dirent<string>[];
    try {
      entries = readdirSync(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const absPath = join(absDir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || IGNORED_DIRS.has(entry.name)) {
          continue;
        }
        walk(absPath);
        continue;
      }
      if (IGNORED_FILES.has(entry.name)) {
        continue;
      }
      files.push(toPosix(relative(root, absPath)));
    }
  };
  walk(root);
  files.sort();
  return { root, files, fileSet: new Set(files) };
};

export const isCodeFile = (path: string) => /\.(ts|tsx)$/.test(path);

const lowerBound = (files: readonly string[], needle: string): number => {
  let low = 0;
  let high = files.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    const value = files[mid];
    if (value !== undefined && value < needle) {
      low = mid + 1;
    } else {
      high = mid;
    }
  }
  return low;
};

const normalizePath = (path: string) => path.replace(/^\.\//, '').replace(/\/+$/, '');

const hasDirectory = (index: RepoIndex, path: string): boolean => {
  const prefix = `${path}/`;
  const start = lowerBound(index.files, prefix);
  const candidate = index.files[start];
  return candidate !== undefined && candidate.startsWith(prefix);
};

export interface ResolvedInputs {
  readonly files: readonly string[];
  readonly missing: readonly string[];
}

export const resolveInputFiles = (
  specs: readonly InputSpec[],
  index: RepoIndex,
): ResolvedInputs => {
  const files = new Set<string>();
  const missing = new Set<string>();

  for (const spec of specs) {
    const path = normalizePath(spec.path);
    if (index.fileSet.has(path)) {
      if (spec.kind !== 'non-code' || !isCodeFile(path)) {
        files.add(path);
      }
      continue;
    }
    if (hasDirectory(index, path)) {
      const prefix = `${path}/`;
      const start = lowerBound(index.files, prefix);
      for (let i = start; i < index.files.length; i += 1) {
        const file = index.files[i];
        if (file === undefined || !file.startsWith(prefix)) {
          break;
        }
        if (spec.kind === 'non-code' && isCodeFile(file)) {
          continue;
        }
        files.add(file);
      }
      continue;
    }
    missing.add(path);
  }

  return { files: [...files].sort(), missing: [...missing].sort() };
};

export const gateSignature = (gate: GateDefinition): string => {
  const inputs = gate.inputs.map((spec) => `${spec.path}:${spec.kind ?? 'all'}`).sort();
  const roots = [...(gate.dependencyRoots ?? [])].sort();
  return JSON.stringify({
    id: gate.id,
    command: gate.command,
    cwd: gate.cwd ?? '.',
    inputs,
    dependencyRoots: roots,
  });
};

export interface FingerprintInput {
  readonly signature: string;
  readonly files: readonly string[];
  readonly missing: readonly string[];
  readonly hashFile: (path: string) => string;
}

export const computeFingerprint = (input: FingerprintInput): string => {
  const hash = createHash('sha256');
  hash.update('gates-fingerprint-v1\n');
  hash.update(input.signature);
  for (const marker of [...new Set(input.missing)].sort()) {
    hash.update('\n!');
    hash.update(marker);
  }
  for (const file of [...new Set(input.files)].sort()) {
    hash.update('\n@');
    hash.update(file);
    hash.update('\0');
    hash.update(input.hashFile(file));
  }
  return hash.digest('hex');
};

export interface FileHasher {
  hash(path: string): string;
}

/** Files rewritten mechanically by `bun run release` (version bump only). */
const VERSIONED_JSON_FILES = new Set([
  'apps/desktop/package.json',
  'apps/desktop/src-tauri/tauri.conf.json',
  'apps/server/package.json',
  'apps/webui/package.json',
  'apps/cli/package.json',
]);
const VERSIONED_CARGO_TOML = 'apps/desktop/src-tauri/Cargo.toml';
const VERSIONED_CARGO_LOCK = 'apps/desktop/src-tauri/Cargo.lock';

function normalizedContent(path: string, content: Buffer): Buffer | string {
  if (VERSIONED_JSON_FILES.has(path)) {
    try {
      const parsed = JSON.parse(content.toString('utf8')) as unknown;
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        return JSON.stringify({ ...(parsed as Record<string, unknown>), version: '0.0.0' });
      }
    } catch {
      return content;
    }
    return content;
  }
  const text = content.toString('utf8');
  if (path === VERSIONED_CARGO_TOML) {
    return text.replace(
      /(^\[package\][\s\S]*?^version = ")[^"]*(")/m,
      (_, prefix: string, suffix: string) => `${prefix}0.0.0${suffix}`,
    );
  }
  if (path === VERSIONED_CARGO_LOCK) {
    return text.replace(
      /(^name = "desktop"\nversion = ")[^"]*(")/m,
      (_, prefix: string, suffix: string) => `${prefix}0.0.0${suffix}`,
    );
  }
  return content;
}

export const createFileHasher = (root: string): FileHasher => {
  const cache = new Map<string, string>();
  return {
    hash(path) {
      const cached = cache.get(path);
      if (cached !== undefined) {
        return cached;
      }
      let value: string;
      try {
        const content = readFileSync(join(root, path));
        value = createHash('sha256').update(normalizedContent(path, content)).digest('hex');
      } catch {
        value = 'unreadable';
      }
      cache.set(path, value);
      return value;
    },
  };
};
