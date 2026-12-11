import { isAbsolute, resolve, sep } from 'node:path';
import { Injectable, ValidationException } from '@harnesys/brix';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { LspPort } from '../../domain/lsp/lsp.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  SourceCapabilityUnavailableException,
  SourceNotFoundException,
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
  line?: number;
  character?: number;
}

@Injectable()
export class LspQueryUseCase {
  constructor(
    private readonly lsp: LspPort,
    private readonly sources: SourceRegistryPort,
    private readonly sourceLocation: SourceLocationPort,
    private readonly machine: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
  ) {}

  async diagnostics(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.diagnostics(query.orgId, { cwd, path: absPath });
  }

  async hover(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.hover(query.orgId, {
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
    });
  }

  async definition(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.definition(query.orgId, {
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
    });
  }

  async references(query: LspSourceQuery): Promise<unknown> {
    const { cwd, absPath } = await this.sourcePaths(query);
    return this.lsp.references(query.orgId, {
      cwd,
      path: absPath,
      line: query.line ?? 0,
      character: query.character ?? 0,
    });
  }

  async sourceRoot(query: Pick<LspSourceQuery, 'orgId' | 'sourceId'>): Promise<string> {
    const source = await this.sources.findById(query.orgId, query.sourceId);
    if (source === null) {
      throw new SourceNotFoundException(query.sourceId);
    }
    const capabilities = sourceCapabilities(source.distribution, {
      localHostId: this.machine.get().id,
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
    return (
      await this.sourceLocation.resolve({
        orgId: query.orgId,
        sourceId: query.sourceId,
        hostId: this.machine.get().id,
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
