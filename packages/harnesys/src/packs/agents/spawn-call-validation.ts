import { codedRunError } from '../../domain/errors.ts';
import type { CapabilityScope } from '../../domain/pack.ts';
import type { AgentResolvedSourcePath } from '../../ports/agents-catalog.ts';
import { AgentWorkspaceInputSchema } from '../../ports/sources.ts';
import type { CreateAgentsToolsParams } from './create-agents-tools.ts';

export { parsedCalls, spawnCallsCountError, spawnCallsShapeError } from './spawn-call-shape.ts';

interface SpawnSourceLevels {
  [path: string]: 'read' | 'edit';
}

interface ResolvedGrants {
  sourceIds?: string[];
  sourceLevels?: Record<string, 'read' | 'edit'>;
}

function pathListOf(raw: unknown, label: string): string[] | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!Array.isArray(raw)) {
    throw codedRunError('spawn_sources_invalid', `${label}.sourcePaths must be an array`);
  }
  const out: string[] = [];
  for (const path of raw) {
    if (typeof path !== 'string' || !path) {
      throw codedRunError('spawn_sources_invalid', `${label}.sourcePaths must contain paths`);
    }
    if (!out.includes(path)) {
      out.push(path);
    }
  }
  return out;
}

function levelMapOf(raw: unknown, label: string): SpawnSourceLevels | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw codedRunError(
      'spawn_source_levels_invalid',
      `${label}.sourceLevels must be an object keyed by absolute path`,
    );
  }
  const out: SpawnSourceLevels = {};
  for (const [path, level] of Object.entries(raw as Record<string, unknown>)) {
    if (!path || (level !== 'read' && level !== 'edit')) {
      throw codedRunError(
        'spawn_source_levels_invalid',
        `${label}.sourceLevels.${path || '<empty>'} must be read|edit`,
      );
    }
    out[path] = level;
  }
  return out;
}

function indexResolvedPaths(
  allPaths: readonly string[],
  resolved: readonly AgentResolvedSourcePath[],
  label: string,
): Map<string, AgentResolvedSourcePath> {
  const byInput = new Map<string, AgentResolvedSourcePath>();
  for (const [index, path] of allPaths.entries()) {
    const ref = resolved[index];
    if (ref === undefined) {
      throw codedRunError('SOURCE_PATH_NOT_FOUND', `${label}.sourcePaths cannot resolve ${path}`);
    }
    byInput.set(path, ref);
  }
  return byInput;
}

function canonicalPathRefs(
  paths: readonly string[] | undefined,
  byInput: Map<string, AgentResolvedSourcePath>,
  shared: Set<string>,
  label: string,
): Map<string, AgentResolvedSourcePath> {
  const canonical = new Map<string, AgentResolvedSourcePath>();
  for (const path of paths ?? []) {
    const ref = byInput.get(path);
    if (ref === undefined) {
      throw codedRunError('SOURCE_PATH_NOT_FOUND', `${label}.sourcePaths cannot resolve ${path}`);
    }
    if (!shared.has(ref.sourceId)) {
      throw codedRunError(
        'spawn_sources_denied',
        `${label}.sourcePaths "${path}" is not shared with this run`,
      );
    }
    canonical.set(ref.path, ref);
  }
  return canonical;
}

interface GrantLevelContext {
  byInput: Map<string, AgentResolvedSourcePath>;
  shared: Set<string>;
  listed: Set<string>;
  restrictToPaths: boolean;
  label: string;
}

function resolveGrantLevels(
  levels: SpawnSourceLevels | undefined,
  ctx: GrantLevelContext,
): Record<string, 'read' | 'edit'> {
  const sourceLevels: Record<string, 'read' | 'edit'> = {};
  for (const [path, level] of Object.entries(levels ?? {})) {
    const ref = ctx.byInput.get(path);
    if (ref === undefined) {
      throw codedRunError(
        'SOURCE_PATH_NOT_FOUND',
        `${ctx.label}.sourceLevels cannot resolve ${path}`,
      );
    }
    if (!ctx.shared.has(ref.sourceId)) {
      throw codedRunError(
        'spawn_source_level_denied',
        `${ctx.label}.sourceLevels "${path}" is not shared with this run`,
      );
    }
    if (ctx.restrictToPaths && !ctx.listed.has(ref.sourceId)) {
      throw codedRunError(
        'spawn_source_levels_invalid',
        `${ctx.label}.sourceLevels "${path}" is not listed in sourcePaths`,
      );
    }
    sourceLevels[ref.sourceId] = level;
  }
  return sourceLevels;
}

async function resolveSpawnGrants(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  rawPaths: unknown,
  rawLevels: unknown,
  label: string,
): Promise<ResolvedGrants> {
  const paths = pathListOf(rawPaths, label);
  const levels = levelMapOf(rawLevels, label);
  if (paths === undefined && levels === undefined) {
    return {};
  }
  const resolve = deps.agents.resolveSourcePaths;
  if (resolve === undefined) {
    throw codedRunError(
      'RUN_HOST_UNKNOWN',
      `${label}.sourcePaths cannot be resolved: this host does not expose source path resolution`,
    );
  }
  const levelPaths = Object.keys(levels ?? {});
  const allPaths = [...new Set([...(paths ?? []), ...levelPaths])];
  const resolved = await resolve.call(deps.agents, scope, allPaths);
  const byInput = indexResolvedPaths(allPaths, resolved, label);
  const shared = new Set(scope.sourceIds);
  const canonical = canonicalPathRefs(paths, byInput, shared, label);
  const listed = new Set([...canonical.values()].map((ref) => ref.sourceId));
  const sourceLevels = resolveGrantLevels(levels, {
    byInput,
    shared,
    listed,
    restrictToPaths: paths !== undefined,
    label,
  });
  const sourceIds = paths === undefined ? undefined : [...listed];
  return {
    ...(sourceIds === undefined ? {} : { sourceIds }),
    ...(levels === undefined ? {} : { sourceLevels }),
  };
}

async function resolveSpawnWorkspace(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  raw: unknown,
  label: string,
): Promise<unknown> {
  if (raw === undefined) {
    throw codedRunError(
      'spawn_workspace_required',
      `${label}.workspace is required: pass an absolute path for the child run`,
    );
  }
  const parsed = AgentWorkspaceInputSchema.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const at = issue === undefined ? '' : `${issue.path.join('.')}: ${issue.message}`;
    throw codedRunError(
      'spawn_workspace_invalid',
      `${label}.workspace is invalid${at === '' ? '' : ` (${at})`}`,
    );
  }
  if (parsed.data.kind === 'inherit' || parsed.data.kind === 'thread') {
    throw codedRunError(
      'spawn_workspace_required',
      `${label}.workspace must be an explicit {kind:"source"|"worktree"|"folder", path}; inherited and thread locations are not accepted`,
    );
  }
  const resolve = deps.agents.resolveWorkspace;
  if (resolve === undefined) {
    throw codedRunError(
      'RUN_HOST_UNKNOWN',
      `${label}.workspace path cannot be resolved: this host does not expose source path resolution`,
    );
  }
  return await resolve.call(deps.agents, scope, parsed.data);
}

export async function resolveSpawnCalls(
  deps: CreateAgentsToolsParams,
  scope: CapabilityScope,
  calls: unknown[],
): Promise<unknown[]> {
  const out: unknown[] = [];
  for (const [idx, item] of calls.entries()) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) {
      out.push(item);
      continue;
    }
    const rec = { ...(item as Record<string, unknown>) };
    const label = `calls[${idx}]`;
    const workspace = await resolveSpawnWorkspace(deps, scope, rec.workspace, label);
    const grants = await resolveSpawnGrants(deps, scope, rec.sourcePaths, rec.sourceLevels, label);
    delete rec.sourcePaths;
    delete rec.sourceLevels;
    delete rec.workspace;
    if (workspace !== undefined) {
      rec.workspace = workspace;
    }
    if (grants.sourceIds !== undefined) {
      rec.sourceIds = grants.sourceIds;
    }
    if (grants.sourceLevels !== undefined) {
      rec.sourceLevels = grants.sourceLevels;
    }
    out.push(rec);
  }
  return out;
}
