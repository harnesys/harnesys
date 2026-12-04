import type { AgentSourceLevel } from '@harnesys/contracts';

export interface SourceGrantSet {
  sourceIds: string[];
  sourceLevels: Record<string, AgentSourceLevel>;
}

export interface DelegatedSourceRequest {
  sourceIds?: readonly string[];
  sourceLevels?: Record<string, AgentSourceLevel>;
}

export interface DelegatedSourceGrantFailure {
  ok: false;
  code: 'spawn_sources_denied' | 'spawn_source_level_denied';
  message: string;
}

export type DelegatedSourceGrantResult =
  | {
      ok: true;
      sourceIds: string[];
      sourceLevels: Record<string, AgentSourceLevel>;
      warnings: string[];
    }
  | DelegatedSourceGrantFailure;

const LEVEL_RANK: Record<AgentSourceLevel, number> = { read: 0, edit: 1 };

function levelOf(levels: Record<string, AgentSourceLevel>, sourceId: string): AgentSourceLevel {
  return levels[sourceId] ?? 'edit';
}

function narrowerLevel(a: AgentSourceLevel, b: AgentSourceLevel): AgentSourceLevel {
  return LEVEL_RANK[a] <= LEVEL_RANK[b] ? a : b;
}

function unique(ids: readonly string[]): string[] {
  const out: string[] = [];
  for (const id of ids) {
    if (!out.includes(id)) {
      out.push(id);
    }
  }
  return out;
}

export function delegatedSourceGrants(
  parent: SourceGrantSet,
  child: SourceGrantSet,
  request: DelegatedSourceRequest = {},
): DelegatedSourceGrantResult {
  const parentIds = unique(parent.sourceIds);
  const parentSet = new Set(parentIds);
  const warnings = clipWarnings(parentSet, parent.sourceLevels, child);
  const denied = requestDenial(parentSet, parent.sourceLevels, request);
  if (denied !== null) {
    return denied;
  }
  const requested =
    request.sourceIds === undefined ? undefined : new Set(unique(request.sourceIds));
  const sourceIds =
    requested === undefined ? parentIds : parentIds.filter((id) => requested.has(id));
  return {
    ok: true,
    sourceIds,
    sourceLevels: effectiveLevels(parent, child, request, sourceIds),
    warnings,
  };
}

function clipWarnings(
  parentSet: ReadonlySet<string>,
  parentLevels: Record<string, AgentSourceLevel>,
  child: SourceGrantSet,
): string[] {
  const warnings: string[] = [];
  for (const id of unique(child.sourceIds)) {
    if (!parentSet.has(id)) {
      warnings.push(`child source grant "${id}" clipped: the parent run does not share it`);
    }
  }
  for (const [id, level] of Object.entries(child.sourceLevels)) {
    if (!parentSet.has(id)) {
      warnings.push(`child source level grant "${id}" clipped: the parent run does not share it`);
      continue;
    }
    const parentLevel = levelOf(parentLevels, id);
    if (LEVEL_RANK[level] > LEVEL_RANK[parentLevel]) {
      warnings.push(
        `child source grant "${id}" clamped: child level ${level} exceeds parent level ${parentLevel}`,
      );
    }
  }
  return warnings;
}

function requestDenial(
  parentSet: ReadonlySet<string>,
  parentLevels: Record<string, AgentSourceLevel>,
  request: DelegatedSourceRequest,
): DelegatedSourceGrantFailure | null {
  const requestedIds =
    request.sourceIds === undefined ? undefined : new Set(unique(request.sourceIds));
  for (const id of requestedIds ?? []) {
    if (!parentSet.has(id)) {
      return {
        ok: false,
        code: 'spawn_sources_denied',
        message: `requested spawn source "${id}" is not shared with the parent run`,
      };
    }
  }
  return levelDenial(parentSet, parentLevels, requestedIds, request.sourceLevels);
}

function levelDenial(
  parentSet: ReadonlySet<string>,
  parentLevels: Record<string, AgentSourceLevel>,
  requestedIds: ReadonlySet<string> | undefined,
  levels: Record<string, AgentSourceLevel> | undefined,
): DelegatedSourceGrantFailure | null {
  if (levels === undefined) {
    return null;
  }
  for (const [id, level] of Object.entries(levels)) {
    if (!parentSet.has(id)) {
      return {
        ok: false,
        code: 'spawn_sources_denied',
        message: `requested spawn source level "${id}" is not shared with the parent run`,
      };
    }
    if (requestedIds !== undefined && !requestedIds.has(id)) {
      return {
        ok: false,
        code: 'spawn_source_level_denied',
        message: `requested spawn source level "${id}" is not listed in sourceIds`,
      };
    }
    const parentLevel = levelOf(parentLevels, id);
    if (LEVEL_RANK[level] > LEVEL_RANK[parentLevel]) {
      return {
        ok: false,
        code: 'spawn_source_level_denied',
        message: `requested spawn source "${id}" level ${level} exceeds parent level ${parentLevel}`,
      };
    }
  }
  return null;
}

function effectiveLevels(
  parent: SourceGrantSet,
  child: SourceGrantSet,
  request: DelegatedSourceRequest,
  sourceIds: readonly string[],
): Record<string, AgentSourceLevel> {
  const levels: Record<string, AgentSourceLevel> = {};
  for (const id of sourceIds) {
    const parentLevel = levelOf(parent.sourceLevels, id);
    const childLevel = levelOf(child.sourceLevels, id);
    const requestedLevel =
      request.sourceLevels === undefined ? parentLevel : (request.sourceLevels[id] ?? parentLevel);
    levels[id] = narrowerLevel(parentLevel, narrowerLevel(childLevel, requestedLevel));
  }
  return levels;
}
