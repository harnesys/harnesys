import type { Source } from '@harnesys/contracts';
import type {
  AgentSourcePathPort,
  CapabilityScope,
  SourcesAttachFolderInput,
  SourcesAttachGitInput,
  SourcesPathKind,
  SourcesPathUnavailable,
  SourcesPort,
  SourcesSummary,
  SourcesUpdateInput,
} from 'harnesys';
import { AttachGitUseCase } from '../../../application/source/attach-git.use-case.ts';
import { AttachLocalFolderUseCase } from '../../../application/source/attach-local-folder.use-case.ts';
import { ListSourcesUseCase } from '../../../application/source/list-sources.use-case.ts';
import { RenameSourceUseCase } from '../../../application/source/rename-source.use-case.ts';
import { SetSourceVisibilityUseCase } from '../../../application/source/set-source-visibility.use-case.ts';
import type { NodeRepository } from '../../../domain/fleet/node-repository.port.ts';
import type { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import type { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import {
  RunHostUnknownException,
  SourceMutationUnsupportedException,
} from '../../../domain/source/source-path.error.ts';

export interface SourceHostNames {
  hosts(orgId: string): Promise<ReadonlyMap<string, string>>;
  connections(orgId: string): Promise<ReadonlyMap<string, string>>;
  findHostId(orgId: string, name: string): Promise<string | null>;
}

export interface SourceHostNamesSources {
  machineConfig: Pick<MachineConfigPort, 'get'>;
  nodes: Pick<NodeRepository, 'list' | 'findByName'>;
  connections: Pick<HostConnectionRepositoryPort, 'list'>;
}

export function createSourceHostNames(sources: SourceHostNamesSources): SourceHostNames {
  return {
    hosts: async (orgId) => {
      const names = new Map<string, string>(
        (await sources.nodes.list(orgId)).map((node) => [node.id, node.name] as const),
      );
      const local = sources.machineConfig.get();
      names.set(local.id, local.name);
      return names;
    },
    connections: async (orgId) =>
      new Map((await sources.connections.list(orgId)).map((row) => [row.id, row.name] as const)),
    findHostId: async (orgId, name) => {
      const local = sources.machineConfig.get();
      if (local.name === name) {
        return local.id;
      }
      return (await sources.nodes.findByName(orgId, name))?.id ?? null;
    },
  };
}

export interface OrgSourcesDeps {
  list: Pick<ListSourcesUseCase, 'execute'>;
  attachFolder: Pick<AttachLocalFolderUseCase, 'execute'>;
  rename: Pick<RenameSourceUseCase, 'execute'>;
  setVisibility: Pick<SetSourceVisibilityUseCase, 'execute'>;
  attachGit?: Pick<AttachGitUseCase, 'execute'>;
  paths?: AgentSourcePathPort;
  hostNames?: SourceHostNames;
}

interface SourceHostNamesView {
  hosts: ReadonlyMap<string, string>;
  connections: ReadonlyMap<string, string>;
}

interface SummaryContext {
  hostId: string;
  names: SourceHostNamesView | null;
  resolvedPath?: string;
}

export class OrgSourcesPort implements SourcesPort {
  constructor(private readonly deps: OrgSourcesDeps) {}

  async list(scope: CapabilityScope): Promise<SourcesSummary[]> {
    const hostId = requireRunHost(scope);
    const [res, names] = await Promise.all([
      this.deps.list.execute({ orgId: scope.orgId, surfaceHostId: hostId }),
      this.namesOf(scope.orgId),
    ]);
    return res.sources.map((source) => toSourcesSummary(source, { hostId, names }));
  }

  async attachFolder(
    scope: CapabilityScope,
    input: SourcesAttachFolderInput,
  ): Promise<SourcesSummary> {
    const hostId = requireRunHost(scope);
    const targetHostId = await this.resolveHostId(scope.orgId, input.host, hostId);
    const source = await this.deps.attachFolder.execute({
      orgId: scope.orgId,
      absolutePath: input.absolutePath,
      hostId: targetHostId,
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.uiVisibility !== undefined ? { uiVisibility: input.uiVisibility } : {}),
    });
    const names = await this.namesOf(scope.orgId);
    return toSourcesSummary(source, { hostId, names });
  }

  async attachGit(scope: CapabilityScope, input: SourcesAttachGitInput): Promise<SourcesSummary> {
    if (this.deps.attachGit === undefined) {
      throw new SourceMutationUnsupportedException(
        'cloning a git source is not wired into this runtime; report it to the user instead of retrying',
      );
    }
    const hostId = requireRunHost(scope);
    const targetHostId = await this.resolveHostId(scope.orgId, input.host, hostId);
    const source = await this.deps.attachGit.execute({
      orgId: scope.orgId,
      url: input.url,
      hostId: targetHostId,
      ...(input.destinationPath !== undefined ? { destinationPath: input.destinationPath } : {}),
      ...(input.name !== undefined ? { name: input.name } : {}),
      ...(input.branch !== undefined ? { branch: input.branch } : {}),
      ...(input.credRef !== undefined ? { credRef: input.credRef } : {}),
      ...(input.uiVisibility !== undefined ? { uiVisibility: input.uiVisibility } : {}),
    });
    const names = await this.namesOf(scope.orgId);
    return toSourcesSummary(source, { hostId, names });
  }

  async update(scope: CapabilityScope, input: SourcesUpdateInput): Promise<SourcesSummary> {
    const hostId = requireRunHost(scope);
    const resolved = await this.resolvePath(scope.orgId, hostId, input.path);
    let source: Source | undefined;
    if (input.name !== undefined) {
      source = await this.deps.rename.execute({
        orgId: scope.orgId,
        sourceId: resolved.sourceId,
        name: input.name,
      });
    }
    if (input.uiVisibility !== undefined) {
      source = await this.deps.setVisibility.execute({
        orgId: scope.orgId,
        sourceId: resolved.sourceId,
        uiVisibility: input.uiVisibility,
      });
    }
    if (source === undefined) {
      throw new Error('sources action "update" requires name or uiVisibility');
    }
    const names = await this.namesOf(scope.orgId);
    return toSourcesSummary(source, {
      hostId,
      names,
      resolvedPath: resolved.sourcePath,
    });
  }

  private async resolveHostId(
    orgId: string,
    hostName: string | undefined,
    fallbackHostId: string,
  ): Promise<string> {
    const name = hostName?.trim();
    if (name === undefined || name === '') {
      return fallbackHostId;
    }
    if (this.deps.hostNames === undefined) {
      throw new SourceMutationUnsupportedException(
        'host names cannot be resolved in this runtime; omit host to use this machine',
      );
    }
    const hostId = await this.deps.hostNames.findHostId(orgId, name);
    if (hostId === null) {
      throw new Error(`host not found: ${name}`);
    }
    return hostId;
  }

  private async resolvePath(
    orgId: string,
    hostId: string,
    path: string,
  ): Promise<{ sourceId: string; sourcePath: string }> {
    if (this.deps.paths === undefined) {
      const listed = await this.deps.list.execute({ orgId, surfaceHostId: hostId });
      const normalized = path.replace(/\/+$/, '');
      const match = listed.sources.find(
        (source) => source.path !== null && source.path.replace(/\/+$/, '') === normalized,
      );
      if (match?.path != null) {
        return { sourceId: match.id, sourcePath: match.path };
      }
      throw new SourceMutationUnsupportedException(
        'source paths cannot be resolved in this runtime; report it to the user instead of retrying',
      );
    }
    const resolved = await this.deps.paths.resolvePath({
      orgId,
      hostId,
      path,
      allow: 'source',
    });
    return { sourceId: resolved.sourceId, sourcePath: resolved.sourcePath };
  }

  private async namesOf(orgId: string): Promise<{
    hosts: ReadonlyMap<string, string>;
    connections: ReadonlyMap<string, string>;
  } | null> {
    if (this.deps.hostNames === undefined) {
      return null;
    }
    const [hosts, connections] = await Promise.all([
      this.deps.hostNames.hosts(orgId),
      this.deps.hostNames.connections(orgId),
    ]);
    return { hosts, connections };
  }
}

function requireRunHost(scope: CapabilityScope): string {
  const hostId = scope.hostId?.trim();
  if (!hostId) {
    throw new RunHostUnknownException();
  }
  return hostId;
}

function toSourcesSummary(source: Source, context: SummaryContext): SourcesSummary {
  const path = resolvedPathOf(source, context.resolvedPath);
  const binding = hostBindingOf(source, context.names);
  return {
    name: source.name,
    path,
    pathKind: pathKindOf(source, path),
    pathUnavailable: pathUnavailableFor(source, context),
    kind: source.vcs === null ? 'folder' : 'git',
    host: binding.host,
    connection: binding.connection,
    hostUnavailable: binding.hostUnavailable,
    isDefault: source.isDefault,
    uiVisibility: source.uiVisibility,
    vcs: source.vcs === null ? null : 'git',
    defaultBranch: source.vcs?.defaultBranch ?? null,
  };
}

function resolvedPathOf(source: Source, resolved: string | null | undefined): string | null {
  if (resolved !== null && resolved !== undefined) {
    return resolved;
  }
  return source.pathKind === 'local' ? source.path : null;
}

function pathKindOf(source: Source, path: string | null): SourcesPathKind {
  if (path === null) {
    return source.pathKind ?? 'remote';
  }
  return 'local';
}

function pathUnavailableFor(
  source: Source,
  context: SummaryContext,
): SourcesPathUnavailable | null {
  if (context.resolvedPath !== null) {
    return null;
  }
  return pathUnavailableOf(source, context.hostId);
}

function hostBindingOf(
  source: Source,
  names: SourceHostNamesView | null,
): { host: string | null; connection: string | null; hostUnavailable: boolean } {
  const hostId = source.distribution.kind === 'host-bound' ? source.distribution.hostId : null;
  const connectionId = source.distribution.kind === 'ssh' ? source.distribution.connectionId : null;
  const host = hostId === null ? null : (names?.hosts.get(hostId) ?? null);
  const connection = connectionId === null ? null : (names?.connections.get(connectionId) ?? null);
  const hostUnavailable =
    (hostId !== null && host === null) || (connectionId !== null && connection === null);
  return { host, connection, hostUnavailable };
}

function pathUnavailableOf(source: Source, runHostId: string): SourcesPathUnavailable | null {
  if (source.distribution.kind === 'ssh') {
    return 'ssh';
  }
  if (source.pathKind === 'local' && source.path !== null) {
    return null;
  }
  if (source.distribution.kind === 'host-bound' && source.distribution.hostId !== runHostId) {
    return 'other-host';
  }
  return 'not-materialized';
}
