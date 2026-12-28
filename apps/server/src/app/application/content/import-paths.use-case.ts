import { isAbsolute, resolve } from 'node:path';
import {
  ConflictException,
  ForbiddenException,
  Injectable,
  ValidationException,
} from '@harnesys/brix';
import type { ContentImportItem, ContentImportResponse } from '@harnesys/contracts';
import {
  ContentAlreadyExistsException,
  ContentPathEscapeException,
} from '../../domain/content/content.error.ts';
import { OrgContentPort } from '../../domain/content/org-content.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { SourcePathProtectedException } from '../../domain/source/source.error.ts';
import { SourcePathRegistryPort } from '../../domain/source/source-path-registry.port.ts';
import { ContentTreeCache } from './content-tree-cache.ts';
import {
  assertImportPathNotProtected,
  canonicalizeHostPath,
  isPathWithinRoot,
  resolveOrgImportRoots,
} from './import-path-guard.ts';
import { hasPath, normalizeRel } from './path-plan.ts';

export interface ImportPathsInput {
  orgId: string;
  sourceId: string;
  items: ContentImportItem[];
  worktreeId?: string;
  principal: Principal;
  isLoopback: boolean;
}

interface PlannedImportMove {
  fromAbs: string;
  canonicalFrom: string;
  toRel: string;
}

function isValidFromAbs(fromAbs: string): boolean {
  return fromAbs.startsWith('/') && isAbsolute(fromAbs) && !fromAbs.includes('\0');
}

function isRethrownImportError(err: unknown): boolean {
  return (
    err instanceof ContentPathEscapeException ||
    err instanceof SourcePathProtectedException ||
    err instanceof ForbiddenException ||
    err instanceof ValidationException
  );
}

@Injectable()
export class ImportPathsUseCase {
  constructor(
    private readonly content: OrgContentPort,
    private readonly treeCache: ContentTreeCache,
    private readonly layout: HostFsLayoutPort,
    private readonly sourcePaths: SourcePathRegistryPort,
    private readonly machineConfig: MachineConfigPort,
  ) {}

  async execute(input: ImportPathsInput): Promise<ContentImportResponse> {
    const moves = await this.plan(input);
    await this.apply(input.orgId, input.sourceId, moves, input.worktreeId);
    this.treeCache.invalidateSource(input.sourceId);
    return {
      imported: moves.map(({ fromAbs, toRel }) => ({ fromAbs, toRel })),
    };
  }

  private async authorizeSourcePath(
    orgId: string,
    fromAbs: string,
    orgRoots: readonly string[],
    allowHostClipboard: boolean,
  ): Promise<string> {
    const canonicalFrom = await canonicalizeHostPath(fromAbs, true);
    if (orgRoots.some((root) => isPathWithinRoot(root, canonicalFrom))) {
      return canonicalFrom;
    }
    if (!allowHostClipboard) {
      throw new ForbiddenException(
        'Import source path must be inside a source belonging to this organization',
      );
    }
    await assertImportPathNotProtected(resolve(fromAbs), fromAbs, this.layout, orgId);
    await assertImportPathNotProtected(canonicalFrom, fromAbs, this.layout, orgId);
    return canonicalFrom;
  }

  private async plan(input: ImportPathsInput): Promise<PlannedImportMove[]> {
    const { orgId, sourceId, items, worktreeId, principal, isLoopback } = input;
    if (
      principal.kind !== 'user' ||
      principal.orgId !== orgId ||
      !principal.capabilities.includes('source.read')
    ) {
      throw new ForbiddenException('Caller is not authorized to import content into this org');
    }
    const orgRoots = await resolveOrgImportRoots(
      orgId,
      this.machineConfig.get().id,
      this.sourcePaths,
      this.layout,
    );
    const allowHostClipboard = principal.isHostAdmin === true && isLoopback === true;
    const moves: PlannedImportMove[] = [];
    const destinations = new Set<string>();

    for (const item of items) {
      const toRel = normalizeRel(item.toRel);
      if (!isValidFromAbs(item.fromAbs) || !toRel) {
        throw new ValidationException('fromAbs and toRel are required');
      }
      const canonicalFrom = await this.authorizeSourcePath(
        orgId,
        item.fromAbs,
        orgRoots,
        allowHostClipboard,
      );
      if (destinations.has(toRel)) {
        throw new ConflictException(`duplicate destination: ${toRel}`);
      }
      destinations.add(toRel);
      if (await hasPath(this.content, orgId, sourceId, toRel, worktreeId)) {
        throw new ContentAlreadyExistsException(toRel);
      }
      moves.push({ fromAbs: item.fromAbs, canonicalFrom, toRel });
    }
    return moves;
  }

  private async apply(
    orgId: string,
    sourceId: string,
    moves: PlannedImportMove[],
    worktreeId?: string,
  ): Promise<void> {
    const done: PlannedImportMove[] = [];
    for (const move of moves) {
      try {
        await this.content.importPaths(orgId, sourceId, move.canonicalFrom, move.toRel, worktreeId);
        done.push(move);
      } catch (err) {
        await this.rollback(orgId, sourceId, done, worktreeId);
        if (isRethrownImportError(err)) {
          throw err;
        }
        throw new ConflictException(
          `Failed to import ${move.toRel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async rollback(
    orgId: string,
    sourceId: string,
    done: PlannedImportMove[],
    worktreeId?: string,
  ): Promise<void> {
    for (const move of [...done].reverse()) {
      try {
        await this.content.remove(orgId, sourceId, move.toRel, worktreeId);
      } catch {}
    }
  }
}
