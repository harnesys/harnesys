import { isAbsolute, resolve, sep } from 'node:path';
import { Injectable, ValidationException } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import {
  type LspCompletionItem,
  type LspDocumentChange,
  type LspDocumentSyncResult,
  LspPort,
} from '../../domain/lsp/lsp.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { RepositoryWorktreePort } from '../../domain/source/repository-worktree.port.ts';
import {
  SourceCapabilityUnavailableException,
  SourceNotFoundException,
  WorktreeNotFoundException,
  WorktreeSourceNotReadyException,
} from '../../domain/source/source.error.ts';
import {
  sourceCapabilities,
  sourceCapabilityRemedy,
} from '../../domain/source/source-capabilities.ts';
import { SourceLocationPort } from '../../domain/source/source-location.port.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';

export interface LspSourceQuery {
  orgId: string;
  sourceId: string;
  path: string;
  worktreeId?: string;
  line?: number;
  character?: number;
  text?: string;
}

export interface LspCompletionQuery extends LspSourceQuery {
  line: number;
  character: number;
  triggerKind?: 1 | 2 | 3;
  triggerCharacter?: string;
}

export interface LspCompletionResolveQuery {
  orgId: string;
  sourceId: string;
  path: string;
  worktreeId?: string;
  item: LspCompletionItem;
}

export interface LspDocumentSyncQuery {
  orgId: string;
  sourceId: string;
  path: string;
  worktreeId?: string;
  version: number;
  baseVersion?: number;
  text?: string;
  changes?: LspDocumentChange[];
}

@Injectable()
export class LspQueryUseCase {
  constructor(
    private readonly lsp: LspPort,
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly worktrees: RepositoryWorktreePort,
    private readonly machine: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  async syncDocument(query: LspDocumentSyncQuery): Promise<LspDocumentSyncResult> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.syncDocument(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      version: query.version,
      ...(query.baseVersion !== undefined ? { baseVersion: query.baseVersion } : {}),
      ...(query.text !== undefined ? { text: query.text } : {}),
      ...(query.changes !== undefined ? { changes: query.changes } : {}),
    });
  }

  async diagnostics(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.diagnostics(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      ...(query.text !== undefined ? { text: query.text } : {}),
    });
  }

  async hover(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.hover(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
      ...(query.text !== undefined ? { text: query.text } : {}),
    });
  }

  async definition(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.definition(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
      ...(query.text !== undefined ? { text: query.text } : {}),
    });
  }

  async references(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.references(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
      ...(query.text !== undefined ? { text: query.text } : {}),
    });
  }

  async completion(query: LspCompletionQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.completion(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      line: query.line,
      character: query.character,
      ...(query.triggerKind !== undefined ? { triggerKind: query.triggerKind } : {}),
      ...(query.triggerCharacter !== undefined ? { triggerCharacter: query.triggerCharacter } : {}),
      ...(query.text !== undefined ? { text: query.text } : {}),
    });
  }

  async resolveCompletion(query: LspCompletionResolveQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.resolveCompletion(query.orgId, {
      sourceId: query.sourceId,
      cwd,
      path: absPath,
      item: query.item,
    });
  }

  async sourceRoot(
    query: Pick<LspSourceQuery, 'orgId' | 'sourceId' | 'worktreeId'>,
  ): Promise<string> {
    const source = await this.sources.findById(query.orgId, query.sourceId);
    if (source === null) {
      throw new SourceNotFoundException(query.sourceId);
    }
    const hostId = this.machine.get().id;
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId: hostId,
      vcs: source.vcs,
    });
    if (!capabilities.lsp) {
      const name =
        source.distribution.kind === 'ssh'
          ? ((await this.connections.findById(query.orgId, source.distribution.connectionId))
              ?.name ?? null)
          : null;
      throw new SourceCapabilityUnavailableException(
        query.sourceId,
        'lsp',
        sourceCapabilityRemedy(source.distribution, 'lsp', name),
      );
    }
    const worktreeId = query.worktreeId?.trim();
    if (worktreeId) {
      const worktree = await this.worktrees.findById(query.orgId, worktreeId);
      if (!worktree || worktree.sourceId !== query.sourceId) {
        throw new WorktreeNotFoundException(worktreeId);
      }
      if (worktree.state !== 'ready') {
        throw new WorktreeSourceNotReadyException(query.sourceId, worktree.hostId);
      }
      if (worktree.hostId !== hostId) {
        throw new SourceCapabilityUnavailableException(
          query.sourceId,
          'lsp',
          `worktree ${worktreeId} is on another host`,
        );
      }
      return worktree.path;
    }
    return (
      await this.sourceLocation.resolve({
        orgId: query.orgId,
        sourceId: query.sourceId,
        hostId,
      })
    ).absoluteRoot;
  }

  private async sourcePaths(query: LspSourceQuery): Promise<{ cwd: string; absPath: string }> {
    const root = await this.sourceRoot(query);
    const absPath = resolveInsideSource(root, query.path);
    return { cwd: root, absPath };
  }
}

export function resolveInsideSource(root: string, path: string): string {
  const candidate = isAbsolute(path) ? resolve(path) : resolve(root, path);
  const rootReal = resolve(root) + sep;
  if (candidate !== resolve(root) && !candidate.startsWith(rootReal)) {
    throw new ValidationException(`path escapes the source root: ${path}`);
  }
  return candidate;
}
