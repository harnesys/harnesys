import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface SetSourceAvailabilityInput {
  orgId: string;
  sourceId: string;
  hostIds: string[];
}

@Injectable()
export class SetSourceAvailabilityUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly sourceView: SourceViewMapper,
  ) {}

  async execute(input: SetSourceAvailabilityInput): Promise<Source> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    const availability = { hostIds: [...new Set(input.hostIds)] };
    await this.sources.updateAvailability(input.orgId, input.sourceId, availability);
    return this.sourceView.toPublicSource({ ...row, availability }, new Date().toISOString());
  }
}
