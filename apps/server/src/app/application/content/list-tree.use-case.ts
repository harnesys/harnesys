import { Injectable } from '@harnesys/brix';
import type { ContentTreeResponse } from '@harnesys/contracts';
import { OrgContentPort } from '../../domain/content/org-content.port.ts';
import { ContentTreeCache } from './content-tree-cache.ts';

export interface ListTreeInput {
  orgId: string;
  sourceId: string;
  path: string;
  worktreeId?: string;
  includeIgnored?: boolean;
  depth?: number;
}

@Injectable()
export class ListTreeUseCase {
  constructor(
    private readonly content: OrgContentPort,
    private readonly cache: ContentTreeCache,
  ) {}

  async execute(input: ListTreeInput): Promise<ContentTreeResponse> {
    const includeIgnored = input.includeIgnored === true;
    const key = JSON.stringify([
      input.orgId,
      input.sourceId,
      input.path,
      input.worktreeId ?? '',
      includeIgnored,
      input.depth ?? null,
    ]);
    const { entries, truncated } = await this.cache.load(
      key,
      {
        orgId: input.orgId,
        sourceId: input.sourceId,
        relPath: input.path,
        ...(input.worktreeId !== undefined ? { worktreeId: input.worktreeId } : {}),
        ...(input.depth !== undefined ? { depth: input.depth } : {}),
      },
      () =>
        this.content.listTree(input.orgId, input.sourceId, input.path, input.worktreeId, {
          includeIgnored,
          ...(input.depth !== undefined ? { depth: input.depth } : {}),
        }),
    );
    return truncated ? { path: input.path, entries, truncated } : { path: input.path, entries };
  }
}
