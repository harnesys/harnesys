import { realpath } from 'node:fs/promises';
import { isAbsolute, sep, win32 } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import type { RepositoryWorktree } from '../../domain/source/repository-worktree.ts';
import {
  RunHostUnknownException,
  SourcePathInvalidException,
  SourcePathIsWorktreeException,
  SourcePathNotFoundException,
  SourcePathNotLocalException,
} from '../../domain/source/source.error.ts';
import type {
  MaterializationProjectionRecord,
  MaterializationRecord,
} from '../../domain/source/source-materialization.port.ts';
import { SourceMaterializationPort } from '../../domain/source/source-materialization.port.ts';
import { isSameOrNestedPath, sourcePathKey } from '../../domain/source/source-path.ts';
import type { SourcePathEntry } from '../../domain/source/source-path-registry.port.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { type SourceRecord, SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export type SourcePathAllow = 'source' | 'source-or-worktree';

export interface SourcePathResolveInput {
  orgId: string;
  hostId: string | null | undefined;
  absolutePath: string;
  allow: SourcePathAllow;
}

export interface SourcePathResolveManyInput {
  orgId: string;
  hostId: string | null | undefined;
  paths: readonly string[];
  allow: SourcePathAllow;
}

export type ResolvedSourcePath =
  | { kind: 'source'; source: SourceRecord; subpath: string | null; root: string }
  | {
      kind: 'worktree';
      source: SourceRecord;
      worktree: RepositoryWorktree;
      subpath: string | null;
      root: string;
    };

interface SourcePathCandidate {
  kind: 'source' | 'worktree';
  path: string;
  pathKey: string;
  source: SourceRecord;
  worktree: RepositoryWorktree | null;
}

interface SourcePathLookups {
  sources: Map<string, SourceRecord>;
  locals: Map<string, MaterializationRecord | null>;
  projections: Map<string, MaterializationProjectionRecord | null>;
  worktrees: Map<string, RepositoryWorktree[]>;
}

@Injectable()
export class SourcePathResolver {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly materializations: SourceMaterializationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly pathRegistry: SourcePathRegistryPort,
  ) {}

  async resolve(input: SourcePathResolveInput): Promise<ResolvedSourcePath> {
    const hostId = input.hostId?.trim();
    if (!hostId) {
      throw new RunHostUnknownException();
    }
    const normalized = await this.normalize(input.absolutePath);
    const lookups = await this.load(hostId, input.orgId);
    const entries = await this.pathRegistry.listPaths(input.orgId, hostId);
    const candidates = this.candidates(entries, lookups);
    const match = this.longestMatch(normalized.key, candidates);
    if (!match) {
      return await this.throwNotResolved(input.orgId, hostId, normalized.path, candidates);
    }
    const subpath = relativeSubpath(normalized.path, normalized.key, match);
    if (match.kind === 'worktree') {
      if (input.allow === 'source') {
        throw new SourcePathIsWorktreeException(normalized.path);
      }
      if (!match.worktree) {
        throw new SourcePathNotFoundException(normalized.path, this.available(candidates));
      }
      return {
        kind: 'worktree',
        source: match.source,
        worktree: match.worktree,
        subpath,
        root: match.path,
      };
    }
    return { kind: 'source', source: match.source, subpath, root: match.path };
  }

  async resolveMany(input: SourcePathResolveManyInput): Promise<ResolvedSourcePath[]> {
    const result: ResolvedSourcePath[] = [];
    for (const path of input.paths) {
      result.push(
        await this.resolve({
          orgId: input.orgId,
          hostId: input.hostId,
          absolutePath: path,
          allow: input.allow,
        }),
      );
    }
    return result;
  }

  private async normalize(absolutePath: string): Promise<{ path: string; key: string }> {
    const trimmed = absolutePath.trim();
    if (!isAbsolute(trimmed) && !win32.isAbsolute(trimmed)) {
      throw new SourcePathInvalidException(`path must be absolute: ${absolutePath}`);
    }
    const withoutTrailing = stripTrailingSeparators(trimmed);
    let resolved = withoutTrailing.normalize('NFC');
    try {
      resolved = (await realpath(resolved)).normalize('NFC');
    } catch {
      resolved = resolved.normalize('NFC');
    }
    return { path: resolved, key: sourcePathKey(resolved) };
  }

  private async load(hostId: string, orgId: string): Promise<SourcePathLookups> {
    const rows = await this.sources.list(orgId);
    const sources = new Map(rows.map((row) => [row.id, row] as const));
    const locals = new Map<string, MaterializationRecord | null>();
    const projections = new Map<string, MaterializationProjectionRecord | null>();
    const worktrees = new Map<string, RepositoryWorktree[]>();
    await Promise.all(
      rows.map(async (row) => {
        locals.set(row.id, await this.materializations.find(orgId, row.id, hostId));
        projections.set(row.id, await this.materializations.findProjection(orgId, row.id, hostId));
        worktrees.set(row.id, await this.worktrees.listForSource(orgId, row.id));
      }),
    );
    return { sources, locals, projections, worktrees };
  }

  private candidates(
    entries: readonly SourcePathEntry[],
    lookups: SourcePathLookups,
  ): SourcePathCandidate[] {
    const result: SourcePathCandidate[] = [];
    for (const entry of entries) {
      const source = lookups.sources.get(entry.sourceId);
      if (!source) {
        continue;
      }
      const candidate =
        entry.kind === 'source'
          ? sourceCandidate(entry, lookups, source)
          : worktreeCandidate(entry, lookups, source);
      if (candidate !== null) {
        result.push(candidate);
      }
    }
    return result;
  }

  private longestMatch(key: string, candidates: SourcePathCandidate[]): SourcePathCandidate | null {
    let match: SourcePathCandidate | null = null;
    for (const candidate of candidates) {
      if (key !== candidate.pathKey && !key.startsWith(`${candidate.pathKey}/`)) {
        continue;
      }
      if (match === null || candidate.pathKey.length > match.pathKey.length) {
        match = candidate;
      }
    }
    return match;
  }

  private available(candidates: SourcePathCandidate[]): string[] {
    return [
      ...new Set(candidates.map((candidate) => `${candidate.source.name} (${candidate.path})`)),
    ].sort();
  }

  private async throwNotResolved(
    orgId: string,
    hostId: string,
    path: string,
    candidates: SourcePathCandidate[],
  ): Promise<never> {
    if (await this.belongsToAnotherHost(orgId, hostId, path)) {
      throw new SourcePathNotLocalException(path);
    }
    throw new SourcePathNotFoundException(path, this.available(candidates));
  }

  private async belongsToAnotherHost(
    orgId: string,
    hostId: string,
    path: string,
  ): Promise<boolean> {
    const key = sourcePathKey(path);
    for (const source of await this.sources.list(orgId)) {
      if (await this.sourceOnOtherHost(orgId, hostId, key, source)) {
        return true;
      }
    }
    return false;
  }

  private async sourceOnOtherHost(
    orgId: string,
    hostId: string,
    key: string,
    source: SourceRecord,
  ): Promise<boolean> {
    if (source.distribution.kind === 'ssh') {
      return isSameOrNestedPath(key, sourcePathKey(source.distribution.remotePath));
    }
    if (source.distribution.kind !== 'host-bound' || source.distribution.hostId === hostId) {
      return false;
    }
    const locals = await this.materializations.listForSource(orgId, source.id);
    if (locals.some((row) => pathMatches(key, row.localPath, row.layoutVersion))) {
      return true;
    }
    const projections = await this.materializations.listProjectionsForSource(orgId, source.id);
    return projections.some((row) => pathMatches(key, row.localPath, row.layoutVersion ?? 1));
  }
}

function sourceCandidate(
  entry: SourcePathEntry,
  lookups: SourcePathLookups,
  source: SourceRecord,
): SourcePathCandidate | null {
  const local = lookups.locals.get(entry.sourceId) ?? null;
  const projection = lookups.projections.get(entry.sourceId) ?? null;
  const record = local ?? projection;
  if (record?.state !== 'ready' || (record.layoutVersion ?? 1) < 2 || !record.localPath) {
    return null;
  }
  return {
    kind: 'source',
    path: record.localPath,
    pathKey: sourcePathKey(record.localPath),
    source,
    worktree: null,
  };
}

function worktreeCandidate(
  entry: SourcePathEntry,
  lookups: SourcePathLookups,
  source: SourceRecord,
): SourcePathCandidate | null {
  const worktree = (lookups.worktrees.get(entry.sourceId) ?? []).find(
    (row) => row.id === entry.worktreeId,
  );
  if (!worktree || worktree.isPrimary || worktree.state !== 'ready' || worktree.layoutVersion < 2) {
    return null;
  }
  return {
    kind: 'worktree',
    path: worktree.path,
    pathKey: worktree.pathKey,
    source,
    worktree,
  };
}

function pathMatches(key: string, localPath: string | null, layoutVersion: number): boolean {
  return (
    localPath !== null && layoutVersion >= 2 && isSameOrNestedPath(key, sourcePathKey(localPath))
  );
}

function stripTrailingSeparators(value: string): string {
  if (value === '/') {
    return value;
  }
  const pattern =
    sep === '\\' || /^[A-Za-z]:/.test(value) || value.startsWith('\\\\') ? /[\\/]+$/ : /\/+$/;
  const stripped = value.replace(pattern, '');
  if (stripped.length === 0) {
    return value[0] ?? value;
  }
  if (/^[A-Za-z]:$/.test(stripped)) {
    return `${stripped}${sep}`;
  }
  return stripped;
}

function relativeSubpath(path: string, key: string, candidate: SourcePathCandidate): string | null {
  if (key === candidate.pathKey) {
    return null;
  }
  for (const separator of ['/', '\\']) {
    if (path.startsWith(`${candidate.path}${separator}`)) {
      return path.slice(candidate.path.length + 1).replace(/\\/g, '/');
    }
  }
  return key.slice(candidate.pathKey.length + 1);
}
