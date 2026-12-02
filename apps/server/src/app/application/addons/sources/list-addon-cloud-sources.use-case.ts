import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourceRegistryPort } from '../../../domain/source/source-registry.port.ts';
import { SourceViewMapper } from '../../source/source-view.mapper.ts';

export interface ListAddonCloudSourcesRequest {
  orgId: string;
  addonId: string;
}

@Injectable()
export class ListAddonCloudSourcesUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(request: ListAddonCloudSourcesRequest): Promise<Source[]> {
    return (await this.sources.list(request.orgId))
      .filter(
        (row) =>
          row.distribution.kind === 'addon-cloud' && row.distribution.addonId === request.addonId,
      )
      .map((row) => this.sourceView.toPublicSource(row));
  }
}
