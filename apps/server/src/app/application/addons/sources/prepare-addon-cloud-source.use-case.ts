import { randomUUID } from 'node:crypto';
import { Injectable } from '@harnesys/brix';
import type { PrepareGitSourceResponse } from '@harnesys/contracts';
import { SourcePathInvalidException } from '../../../domain/source/source.error.ts';
import { AddonCloudMaterializer } from './addon-cloud.materializer.ts';

export interface PrepareAddonCloudSourceRequest {
  orgId: string;
  sourceId: string;
  hostId: string;
}

@Injectable()
export class PrepareAddonCloudSourceUseCase {
  constructor(private readonly materializer: AddonCloudMaterializer) {}

  async execute(input: PrepareAddonCloudSourceRequest): Promise<PrepareGitSourceResponse> {
    const record = await this.materializer.requireSource(input.orgId, input.sourceId);
    this.materializer.requireLocalHost(input.hostId);
    const targetPath = await this.materializer.localPath(input.orgId, input.sourceId, input.hostId);
    if (!targetPath) {
      throw new SourcePathInvalidException('source has no stored path on the local host');
    }
    if (await this.materializer.isReady(input.orgId, input.sourceId, input.hostId)) {
      return {
        sourceId: input.sourceId,
        hostId: input.hostId,
        operationId: randomUUID(),
        state: 'ready',
        worktreeId: null,
        path: targetPath,
      };
    }
    const outcome = await this.materializer.materialize(record, input.hostId, { targetPath });
    return {
      sourceId: input.sourceId,
      hostId: input.hostId,
      operationId: randomUUID(),
      state: outcome.state,
      worktreeId: null,
      path: outcome.localPath ?? targetPath,
    };
  }
}
