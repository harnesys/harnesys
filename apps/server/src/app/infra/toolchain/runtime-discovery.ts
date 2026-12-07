import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { ToolchainLanguage, ToolchainRuntimeAction } from '@harnesys/contracts';
import { isExecutable } from './effective-path.ts';
import type { ScannedRuntime } from './runtime-types.ts';

export interface RuntimeScanRoot {
  manager: string;
  subpaths: string[];
  binCandidates: string[][];
  executables: string[];
  versionOf: (name: string) => string | null;
  idOf?: (name: string) => string;
  actions: ToolchainRuntimeAction[];
}

export function scanRuntimeRoots(input: {
  home: string;
  language: ToolchainLanguage;
  roots: readonly RuntimeScanRoot[];
}): ScannedRuntime[] {
  const entries: ScannedRuntime[] = [];
  for (const root of input.roots) {
    for (const subpath of root.subpaths) {
      const parent = join(input.home, subpath);
      if (!existsSync(parent)) {
        continue;
      }
      entries.push(...readVersions(parent, root, input.language));
    }
  }
  return entries;
}

export function compareRuntimeVersionsDesc(
  left: Pick<ScannedRuntime, 'version' | 'id'>,
  right: Pick<ScannedRuntime, 'version' | 'id'>,
): number {
  const delta = compareVersionParts(left.version, right.version);
  if (delta !== 0) {
    return -delta;
  }
  return left.id.localeCompare(right.id);
}

export function latestRuntime<T extends Pick<ScannedRuntime, 'version' | 'id'>>(
  entries: readonly T[],
): T | undefined {
  return [...entries].sort(compareRuntimeVersionsDesc)[0];
}

export function pickRuntime<T extends Pick<ScannedRuntime, 'version' | 'id'>>(
  entries: readonly T[],
  setting: string,
): T | undefined {
  if (setting !== 'auto') {
    return entries.find((entry) => entry.id === setting);
  }
  return latestRuntime(entries);
}

export function numericParts(version: string): number[] {
  return version
    .replace(/^v/, '')
    .split(/[.-]/)
    .map((part) => Number.parseInt(part, 10))
    .map((num) => (Number.isNaN(num) ? 0 : num));
}

function readVersions(
  parent: string,
  root: RuntimeScanRoot,
  language: ToolchainLanguage,
): ScannedRuntime[] {
  const entries: ScannedRuntime[] = [];
  for (const name of readdirSync(parent)) {
    if (name.startsWith('.')) {
      continue;
    }
    const version = root.versionOf(name);
    if (version === null) {
      continue;
    }
    const rootDir = join(parent, name);
    const binDir = pickBinDir(rootDir, root);
    if (binDir === undefined) {
      continue;
    }
    entries.push({
      id: root.idOf?.(name) ?? `${root.manager}-${name}`,
      language,
      manager: root.manager,
      version,
      binDir,
      rootDir,
      actions: root.actions,
    });
  }
  return entries;
}

function pickBinDir(rootDir: string, root: RuntimeScanRoot): string | undefined {
  for (const candidate of root.binCandidates) {
    const binDir = join(rootDir, ...candidate);
    if (root.executables.some((executable) => isExecutable(join(binDir, executable)))) {
      return binDir;
    }
  }
  return undefined;
}

function compareVersionParts(left: string, right: string): number {
  const leftParts = numericParts(left);
  const rightParts = numericParts(right);
  const length = Math.max(leftParts.length, rightParts.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (leftParts[index] ?? 0) - (rightParts[index] ?? 0);
    if (diff !== 0) {
      return diff;
    }
  }
  return 0;
}
