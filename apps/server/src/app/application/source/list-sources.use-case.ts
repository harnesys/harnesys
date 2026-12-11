import { Injectable } from '@harnesys/brix';
import type { SourcesListResponse } from '@harnesys/contracts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { filterSourcesByVisibility } from '../../domain/source/ui-visibility.policy.ts';
import { EnsureWorkspaceUseCase } from './ensure-workspace.use-case.ts';
import { SourcePathView } from './source-path-view.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface ListSourcesInput {
  orgId: string;
  surfaceHostId: string | null;
}

@Injectable()
export class ListSourcesUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly ensureWorkspace: EnsureWorkspaceUseCase,
    private readonly sourceView: SourceViewMapper,
    private readonly sourcePathView: SourcePathView,
  ) {}

  async execute(input: ListSourcesInput): Promise<SourcesListResponse> {
    if ((await this.sources.findDefaultSource(input.orgId)) === null) {
      await this.ensureWorkspace.execute(input.orgId);
    }
    const rows = await this.sources.list(input.orgId);
    const paths = await this.sourcePathView.viewMany(
      input.orgId,
      rows.map((row) => row.id),
      input.surfaceHostId,
    );
    const all = rows.map((row) => {
      const sourcePath = paths.get(row.id);
      return this.sourceView.toPublicSource(
        row,
        undefined,
        sourcePath,
        sourcePath?.primaryWorktreeState ?? null,
      );
    });
    return {
      sources: filterSourcesByVisibility(all, input.surfaceHostId),
    };
  }
}
