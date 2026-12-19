import { Injectable } from '@harnesys/brix';
import type { ContentStat } from '@harnesys/contracts';
import { OrgContentPort } from '../../domain/content/org-content.port.ts';
import { ContentTreeCache } from './content-tree-cache.ts';

export interface DuplicatePathInput {
  orgId: string;
  sourceId: string;
  path: string;
  worktreeId?: string;
}

@Injectable()
export class DuplicatePathUseCase {
  constructor(
    private readonly content: OrgContentPort,
    private readonly treeCache: ContentTreeCache,
  ) {}

  async execute(input: DuplicatePathInput): Promise<ContentStat> {
    const stat = await this.content.duplicate(
      input.orgId,
      input.sourceId,
      input.path,
      input.worktreeId,
    );
    this.treeCache.invalidateSource(input.sourceId);
    return stat;
  }
}
