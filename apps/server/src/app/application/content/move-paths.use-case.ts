import { randomUUID } from 'node:crypto';
import { ConflictException, Injectable } from '@harnesys/brix';
import type { ContentMoveItem, ContentMoveResponse } from '@harnesys/contracts';
import { OrgContentPort } from '../../domain/content/org-content.port.ts';
import { ContentTreeCache } from './content-tree-cache.ts';
import { hasPath, planRelMoves, type ResolvedRelMove } from './path-plan.ts';

export interface MovePathsInput {
  orgId: string;
  sourceId: string;
  items: ContentMoveItem[];
  worktreeId?: string;
  overwrite?: boolean;
}

interface AppliedMove {
  move: ResolvedRelMove;
  backupRel?: string;
}

@Injectable()
export class MovePathsUseCase {
  constructor(
    private readonly content: OrgContentPort,
    private readonly treeCache: ContentTreeCache,
  ) {}

  async execute(input: MovePathsInput): Promise<ContentMoveResponse> {
    const moves = await planRelMoves({
      verb: 'move',
      port: this.content,
      orgId: input.orgId,
      sourceId: input.sourceId,
      items: input.items,
      worktreeId: input.worktreeId,
      overwrite: input.overwrite,
    });
    await this.apply(input.orgId, input.sourceId, moves, input.worktreeId, input.overwrite);
    this.treeCache.invalidateSource(input.sourceId);
    return { moved: moves.map(({ fromRel, toRel }) => ({ from: fromRel, to: toRel })) };
  }

  private async apply(
    orgId: string,
    sourceId: string,
    moves: ResolvedRelMove[],
    worktreeId?: string,
    overwrite?: boolean,
  ): Promise<void> {
    const done: AppliedMove[] = [];
    for (const move of moves) {
      try {
        done.push(await this.moveWithReplace(orgId, sourceId, move, worktreeId, overwrite));
      } catch (err) {
        await this.rollback(orgId, sourceId, done, worktreeId);
        throw new ConflictException(
          `Failed to move ${move.fromRel}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
    await this.removeBackups(orgId, sourceId, done, worktreeId);
  }

  private async moveWithReplace(
    orgId: string,
    sourceId: string,
    move: ResolvedRelMove,
    worktreeId?: string,
    overwrite?: boolean,
  ): Promise<AppliedMove> {
    const destinationExists =
      overwrite === true && (await hasPath(this.content, orgId, sourceId, move.toRel, worktreeId));
    const backupRel = destinationExists ? replaceBackupPath(move.toRel) : undefined;
    if (backupRel !== undefined) {
      await this.content.move(orgId, sourceId, move.toRel, backupRel, worktreeId);
    }
    try {
      await this.content.move(orgId, sourceId, move.fromRel, move.toRel, worktreeId);
    } catch (err) {
      if (backupRel !== undefined) {
        try {
          await this.content.move(orgId, sourceId, backupRel, move.toRel, worktreeId);
        } catch {}
      }
      throw err;
    }
    return { move, ...(backupRel === undefined ? {} : { backupRel }) };
  }

  private async removeBackups(
    orgId: string,
    sourceId: string,
    done: AppliedMove[],
    worktreeId?: string,
  ): Promise<void> {
    for (const applied of done) {
      if (applied.backupRel === undefined) {
        continue;
      }
      try {
        await this.content.remove(orgId, sourceId, applied.backupRel, worktreeId);
      } catch {}
    }
  }

  private async rollback(
    orgId: string,
    sourceId: string,
    done: AppliedMove[],
    worktreeId?: string,
  ): Promise<void> {
    for (const applied of [...done].reverse()) {
      try {
        await this.content.move(
          orgId,
          sourceId,
          applied.move.toRel,
          applied.move.fromRel,
          worktreeId,
        );
      } catch {}
      if (applied.backupRel !== undefined) {
        try {
          await this.content.move(
            orgId,
            sourceId,
            applied.backupRel,
            applied.move.toRel,
            worktreeId,
          );
        } catch {}
      }
    }
  }
}

function replaceBackupPath(toRel: string): string {
  const slash = toRel.lastIndexOf('/');
  const dir = slash >= 0 ? toRel.slice(0, slash) : '';
  const name = `.harnesys-replace-${randomUUID()}`;
  return dir ? `${dir}/${name}` : name;
}
