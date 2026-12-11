import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import {
  SourceNotFoundException,
  SourcePathInvalidException,
} from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { SourcePathView } from './source-path-view.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface RenameSourceInput {
  orgId: string;
  sourceId: string;
  name: string;
  surfaceHostId?: string | null;
}

@Injectable()
export class RenameSourceUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly sourceView: SourceViewMapper,
    private readonly sourcePathView: SourcePathView,
  ) {}

  async execute(input: RenameSourceInput): Promise<Source> {
    const name = input.name.trim();
    if (!name) {
      throw new SourcePathInvalidException('name is required');
    }
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    await this.sources.updateName(input.orgId, input.sourceId, name);
    this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
    const sourcePath = await this.sourcePathView.view(
      input.orgId,
      input.sourceId,
      input.surfaceHostId ?? null,
    );
    return this.sourceView.toPublicSource({ ...row, name }, new Date().toISOString(), sourcePath);
  }
}
