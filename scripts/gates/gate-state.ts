import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { DependencyResolver } from './gate-deps.ts';
import { withStateLock } from './gate-locks.ts';
import {
  computeFingerprint,
  gateSignature,
  type ResolvedInputs,
} from './gate-files.ts';
import type { GateDefinition, GateStateEntry, GateStateFile } from './gate-types.ts';

export const STATE_VERSION = 1;

export const stateFilePath = (root: string): string =>
  join(root, '.cache', 'gates', 'state.json');

export const loadGateState = (root: string): GateStateFile => {
  const path = stateFilePath(root);
  if (!existsSync(path)) {
    return { version: STATE_VERSION, gates: {} };
  }
  try {
    const parsed = JSON.parse(readFileSync(path, 'utf8')) as Partial<GateStateFile>;
    if (parsed.version !== STATE_VERSION || typeof parsed.gates !== 'object' || parsed.gates === null) {
      return { version: STATE_VERSION, gates: {} };
    }
    return { version: STATE_VERSION, gates: parsed.gates };
  } catch {
    return { version: STATE_VERSION, gates: {} };
  }
};

export const saveGateState = (root: string, state: GateStateFile): void => {
  const path = stateFilePath(root);
  mkdirSync(dirname(path), { recursive: true });
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, `${JSON.stringify(state, null, 2)}\n`);
  renameSync(temp, path);
};

export const clearGateState = (root: string): void => {
  rmSync(stateFilePath(root), { force: true });
};

/**
 * Update one gate entry under a lock, merging with the latest on-disk state
 * so concurrent runs do not clobber each other's fresh results.
 */
export const updateGateStateEntry = async (
  root: string,
  gateId: string,
  entry: (current: GateStateEntry | undefined) => GateStateEntry,
  memoryState?: GateStateFile,
): Promise<GateStateEntry> => {
  return withStateLock(root, () => {
    const current = loadGateState(root);
    const previous = current.gates[gateId];
    const next = entry(previous);
    current.gates[gateId] = next;
    saveGateState(root, current);
    if (memoryState !== undefined) {
      memoryState.gates[gateId] = next;
    }
    return next;
  });
};

export interface FingerprintContext {
  resolve(gate: GateDefinition): ResolvedInputs;
  hash(path: string): string;
}

export const buildGateFingerprint = (
  gate: GateDefinition,
  dependencyFiles: readonly string[],
  ctx: FingerprintContext,
): string => {
  const { files, missing } = ctx.resolve(gate);
  return computeFingerprint({
    signature: `${STATE_VERSION}\n${gateSignature(gate)}`,
    files: [...files, ...dependencyFiles],
    missing,
    hashFile: ctx.hash,
  });
};

export const buildPassedEntry = (
  gate: GateDefinition,
  ctx: FingerprintContext,
  dependencyResolver: DependencyResolver | undefined,
  durationMs: number,
): GateStateEntry => {
  const { files } = ctx.resolve(gate);
  let dependencyFiles: string[] = [];
  if (gate.dependencyRoots && gate.dependencyRoots.length > 0 && dependencyResolver) {
    const closure = dependencyResolver.closure(gate.dependencyRoots);
    const explicit = new Set(files);
    dependencyFiles = closure.filter((file) => !explicit.has(file));
  }
  const fingerprint = buildGateFingerprint(gate, dependencyFiles, ctx);
  return {
    status: 'passed',
    fingerprint,
    ...(gate.dependencyRoots ? { dependencyFiles } : {}),
    durationMs,
    finishedAt: new Date().toISOString(),
  };
};

export type StaleReason = 'fresh' | 'new' | 'last-failed' | 'inputs-changed';

export interface FreshnessResult {
  readonly fresh: boolean;
  readonly reason: StaleReason;
  readonly fingerprint?: string;
}

export const evaluateFreshness = (
  gate: GateDefinition,
  entry: GateStateEntry | undefined,
  ctx: FingerprintContext,
): FreshnessResult => {
  if (!entry) {
    return { fresh: false, reason: 'new' };
  }
  if (entry.status !== 'passed') {
    return { fresh: false, reason: 'last-failed' };
  }
  if (gate.dependencyRoots && !entry.dependencyFiles) {
    return { fresh: false, reason: 'inputs-changed' };
  }
  const fingerprint = buildGateFingerprint(gate, entry.dependencyFiles ?? [], ctx);
  if (fingerprint === entry.fingerprint) {
    return { fresh: true, reason: 'fresh', fingerprint };
  }
  return { fresh: false, reason: 'inputs-changed', fingerprint };
};
