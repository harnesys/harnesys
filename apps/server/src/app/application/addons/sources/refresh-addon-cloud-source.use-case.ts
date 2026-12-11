import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourcePathInvalidException } from '../../../domain/source/source.error.ts';
import { SourceViewMapper } from '../../source/source-view.mapper.ts';
import { AddonCloudMaterializer } from './addon-cloud.materializer.ts';

export interface RefreshAddonCloudSourceRequest {
  orgId: string;
  sourceId: string;
  hostId: string;
}

export interface RefreshAddonCloudSourceResult {
  source: Source;
  state: 'materializing' | 'ready' | 'failed';
  conflicts: string[];
}

@Injectable()
export class RefreshAddonCloudSourceUseCase {
  constructor(
    private readonly materializer: AddonCloudMaterializer,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: RefreshAddonCloudSourceRequest): Promise<RefreshAddonCloudSourceResult> {
    const record = await this.materializer.requireSource(input.orgId, input.sourceId);
    this.materializer.requireLocalHost(input.hostId);
    const targetPath = await this.materializer.localPath(input.orgId, input.sourceId, input.hostId);
    if (!targetPath) {
      throw new SourcePathInvalidException('source has no stored path on the local host');
    }
    const conflicts = await this.materializer.flushLocalEdits(record);
    const outcome = await this.materializer.materialize(record, input.hostId, {
      targetPath,
      force: true,
    });
    return {
      source: this.sourceView.toPublicSource(record, new Date().toISOString()),
      state: outcome.state,
      conflicts,
    };
  }
}
