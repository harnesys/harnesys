import type {
  AgentChangeDiff,
  AgentChangeRevertResult,
  AgentChangeSetChanges,
  CapabilityDelta,
} from '../../domain/agent-administration.ts';
import { codedRunError } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentChangeSetCatalogResult } from '../../ports/agents-catalog.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';

const SOURCE_PATH_UNAVAILABLE_TEXT = '(source path unavailable on this host)';

export type SourceLevels = Record<string, 'read' | 'edit'>;

export interface ChangeToolChanges
  extends Omit<AgentChangeSetChanges, 'sharedSourceIds' | 'sourceLevels'> {
  sharedSourcePaths?: string[];
  sourceLevels?: SourceLevels;
}

interface SourcePathRecord {
  path: string;
  sourceId: string;
}

async function resolveSourcePaths(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  paths: readonly string[],
): Promise<Map<string, SourcePathRecord>> {
  const resolve = deps.agents.resolveSourcePaths;
  if (resolve === undefined) {
    throw codedRunError(
      'RUN_HOST_UNKNOWN',
      'source paths cannot be resolved: this host does not expose source path resolution (RUN_HOST_UNKNOWN)',
    );
  }
  let resolved: SourcePathRecord[];
  try {
    resolved = await resolve.call(deps.agents, scope, paths);
  } catch (error) {
    throw asPathError(error);
  }
  const shared = new Set(scope.sourceIds);
  const byPath = new Map<string, SourcePathRecord>();
  for (const [index, input] of paths.entries()) {
    const record = resolved[index];
    if (record === undefined || !shared.has(record.sourceId)) {
      throw codedRunError(
        'SOURCE_PATH_NOT_FOUND',
        `source path not found: ${input} (SOURCE_PATH_NOT_FOUND)`,
      );
    }
    byPath.set(input, record);
  }
  return byPath;
}

function stringCode(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asPathError(error: unknown): Error {
  const candidate = error as { errorCode?: unknown; code?: unknown; message?: unknown };
  const code = stringCode(candidate.errorCode) ?? stringCode(candidate.code);
  if (code !== null) {
    const message = typeof candidate.message === 'string' ? candidate.message : code;
    return codedRunError(code, message.includes(code) ? message : `${message} (${code})`);
  }
  return error instanceof Error ? error : new Error(String(error));
}

export async function resolveChanges(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  changes: ChangeToolChanges,
): Promise<AgentChangeSetChanges> {
  const paths = changes.sharedSourcePaths;
  const levels = changes.sourceLevels;
  if (paths === undefined && levels === undefined) {
    return changes;
  }
  const levelPaths = Object.keys(levels ?? {});
  const allPaths = [...new Set([...(paths ?? []), ...levelPaths])];
  const resolved = await resolveSourcePaths(deps, scope, allPaths);
  const sharedIds = paths === undefined ? undefined : canonicalIds(paths, resolved);
  const sourceLevels: SourceLevels = {};
  for (const [path, level] of Object.entries(levels ?? {})) {
    const record = resolved.get(path);
    if (record === undefined) {
      throw codedRunError(
        'SOURCE_PATH_NOT_FOUND',
        `source path not found: ${path} (SOURCE_PATH_NOT_FOUND)`,
      );
    }
    if (paths !== undefined && !sharedIds?.includes(record.sourceId)) {
      throw codedRunError(
        'SOURCE_PATH_NOT_FOUND',
        `source path not found for this change: ${path} (SOURCE_PATH_NOT_FOUND)`,
      );
    }
    sourceLevels[record.sourceId] = level;
  }
  const rest: Partial<ChangeToolChanges> = { ...changes };
  delete rest.sharedSourcePaths;
  delete rest.sourceLevels;
  return {
    ...rest,
    ...(sharedIds === undefined ? {} : { sharedSourceIds: sharedIds }),
    ...(levels === undefined ? {} : { sourceLevels }),
  };
}

function canonicalIds(paths: readonly string[], resolved: Map<string, SourcePathRecord>): string[] {
  const ids: string[] = [];
  for (const path of paths) {
    const record = resolved.get(path);
    if (record !== undefined && !ids.includes(record.sourceId)) {
      ids.push(record.sourceId);
    }
  }
  return ids;
}

async function sourcePathsOfIds(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  ids: readonly string[],
): Promise<Record<string, string | null>> {
  if (ids.length === 0) {
    return {};
  }
  const resolve = deps.agents.sourcePathsByIds;
  if (resolve === undefined) {
    return {};
  }
  return await resolve.call(deps.agents, scope, ids);
}

function pathListOf(ids: readonly string[], paths: Record<string, string | null>): string[] {
  return ids.map((id) => paths[id] ?? SOURCE_PATH_UNAVAILABLE_TEXT);
}

function levelMapOf(
  value: unknown,
  paths: Record<string, string | null>,
): Record<string, 'read' | 'edit'> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  const out: Record<string, 'read' | 'edit'> = {};
  for (const [id, level] of Object.entries(value)) {
    if (level === 'read' || level === 'edit') {
      out[paths[id] ?? SOURCE_PATH_UNAVAILABLE_TEXT] = level;
    }
  }
  return out;
}

function idsOfDiffValue(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((id): id is string => typeof id === 'string' && id.length > 0)
    : [];
}

function addAll(target: Set<string>, values: readonly string[]): void {
  for (const value of values) {
    target.add(value);
  }
}

function addLevelKeys(target: Set<string>, value: unknown): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return;
  }
  addAll(target, Object.keys(value));
}

function diffSourceIds(diff: AgentChangeDiff): string[] {
  const ids = new Set<string>();
  for (const [key, entry] of Object.entries(diff)) {
    if (key === 'sharedSourceIds') {
      addAll(ids, idsOfDiffValue(entry.before));
      addAll(ids, idsOfDiffValue(entry.after));
    } else if (key === 'sourceLevels') {
      addLevelKeys(ids, entry.before);
      addLevelKeys(ids, entry.after);
    }
  }
  return [...ids];
}

async function mapDiff(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  diff: AgentChangeDiff,
): Promise<AgentChangeDiff> {
  const paths = await sourcePathsOfIds(deps, scope, diffSourceIds(diff));
  const out: AgentChangeDiff = {};
  for (const [key, entry] of Object.entries(diff)) {
    if (key === 'sharedSourceIds') {
      out.sharedSourcePaths = {
        before: pathListOf(idsOfDiffValue(entry.before), paths),
        after: pathListOf(idsOfDiffValue(entry.after), paths),
      };
      continue;
    }
    if (key === 'sourceLevels') {
      out.sourceLevels = {
        before: levelMapOf(entry.before, paths),
        after: levelMapOf(entry.after, paths),
      };
      continue;
    }
    out[key] = entry;
  }
  return out;
}

function mapDeltaPaths(
  delta: CapabilityDelta,
  paths: Record<string, string | null>,
): CapabilityDelta {
  return {
    ...delta,
    sourcesAdded: pathListOf(delta.sourcesAdded, paths),
    sourceLevelsUpgraded: pathListOf(delta.sourceLevelsUpgraded, paths),
  };
}

export async function mapChangeSetResult(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  result: AgentChangeSetCatalogResult,
): Promise<AgentChangeSetCatalogResult> {
  const ids = new Set<string>([
    ...result.capabilityDelta.sourcesAdded,
    ...result.capabilityDelta.sourceLevelsUpgraded,
    ...diffSourceIds(result.diff),
  ]);
  const paths = await sourcePathsOfIds(deps, scope, [...ids]);
  return {
    ...result,
    capabilityDelta: mapDeltaPaths(result.capabilityDelta, paths),
    diff: await mapDiff(deps, scope, result.diff),
  };
}

export async function mapRevertResult(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  result: AgentChangeRevertResult,
): Promise<AgentChangeRevertResult> {
  return { ...result, diff: await mapDiff(deps, scope, result.diff) };
}
