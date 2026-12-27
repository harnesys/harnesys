import { Injectable, ValidationException } from '@harnesys/brix';
import type { Source, UiVisibility } from '@harnesys/contracts';
import { SourceNotFoundException } from '../../domain/source/source.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { SourceRegistryEventsPort } from '../../domain/source/source-registry-events.port.ts';
import { canUseHostVisibility } from '../../domain/source/ui-visibility.policy.ts';
import { SourcePathView } from './source-path-view.ts';
import { SourceViewMapper } from './source-view.mapper.ts';

export interface SetSourceVisibilityInput {
  orgId: string;
  sourceId: string;
  uiVisibility: UiVisibility;
  surfaceHostId?: string | null;
}

@Injectable()
export class SetSourceVisibilityUseCase {
  constructor(
    private readonly sources: SourceRegistryPort,
    private readonly registryEvents: SourceRegistryEventsPort,
    private readonly sourceView: SourceViewMapper,
    private readonly sourcePathView: SourcePathView,
  ) {}

  async execute(input: SetSourceVisibilityInput): Promise<Source> {
    const row = await this.sources.findById(input.orgId, input.sourceId);
    if (!row) {
      throw new SourceNotFoundException(input.sourceId);
    }
    if (input.uiVisibility === 'host' && !canUseHostVisibility(row.distribution)) {
      throw new ValidationException(
        row.distribution.kind === 'ssh'
          ? 'SSH sources are visible to the organization. Host visibility requires a fleet node.'
          : 'Add-on sources are visible to the organization. Host visibility requires a host-bound source.',
      );
    }
    await this.sources.updateVisibility(input.orgId, input.sourceId, input.uiVisibility);
    this.registryEvents.emit({ orgId: input.orgId, sourceId: input.sourceId });
    const sourcePath = await this.sourcePathView.view(
      input.orgId,
      input.sourceId,
      input.surfaceHostId ?? null,
    );
    return this.sourceView.toPublicSource(
      { ...row, uiVisibility: input.uiVisibility },
      new Date().toISOString(),
      sourcePath,
    );
  }
}
