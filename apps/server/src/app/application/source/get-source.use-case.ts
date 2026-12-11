import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { isSourceVisibleToSurface } from '../../domain/source/ui-visibility.policy.ts';
import { SourcePathView } from './source-path-view.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface GetSourceInput {
  orgId: string;
  sourceId: string;
  surfaceHostId: string | null;
}

@Injectable()
export class GetSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly sourceView: SourceViewMapper,
    private readonly sourcePathView: SourcePathView,
  ) {}

  async execute(input: GetSourceInput): Promise<Source> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row || !isSourceVisibleToSurface(row, input.surfaceHostId)) {
      throw new SourceNotFoundException(input.sourceId);
    }
    const sourcePath = await this.sourcePathView.view(
      input.orgId,
      input.sourceId,
      input.surfaceHostId,
    );
    return this.sourceView.toPublicSource(
      row,
      undefined,
      sourcePath,
      sourcePath.primaryWorktreeState,
    );
  }
}
