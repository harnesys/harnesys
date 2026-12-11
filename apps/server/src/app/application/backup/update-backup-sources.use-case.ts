import { Injectable, ValidationException } from '@harnesys/brix';
import type { SourceBackupListResponse } from '@harnesys/contracts';
import { SourceBackupSelectionPort } from '../../domain/source/source-backup-selection.port.ts';
import { DefaultSourceBackupUnavailableException } from '../../domain/source/source-path.error.ts';
import { SourceRegistryPort } from '../../domain/source/source-registry.port.ts';
import { ListBackupSourcesUseCase } from './list-backup-sources.use-case.ts';

export interface BackupSourceIncludeUpdate {
  sourceId: string;
  include: boolean;
}

export interface UpdateBackupSourcesInput {
  orgId: string;
  updates: BackupSourceIncludeUpdate[];
}

@Injectable()
export class UpdateBackupSourcesUseCase {
  constructor(
    private readonly list: ListBackupSourcesUseCase,
    private readonly sources: SourceRegistryPort,
    private readonly selection: SourceBackupSelectionPort,
  ) {}

  async execute(input: UpdateBackupSourcesInput): Promise<SourceBackupListResponse> {
    if (input.updates.length === 0) {
      throw new ValidationException('at least one backup source update is required');
    }
    const defaultSource = await this.sources.findDefaultSource(input.orgId);
    const current = await this.list.execute({ orgId: input.orgId });
    const rows = new Map(current.sources.map((row) => [row.sourceId, row]));
    const now = new Date().toISOString();
    for (const update of input.updates) {
      const row = rows.get(update.sourceId);
      if (row === undefined) {
        throw new ValidationException(`unknown backup source: ${update.sourceId}`);
      }
      if (defaultSource?.id === update.sourceId) {
        if (!update.include) {
          throw new DefaultSourceBackupUnavailableException(
            'the default source is always included',
          );
        }
        await this.selection.ensureWorkspaceRow(input.orgId, update.sourceId, now);
        continue;
      }
      if (update.include && !row.availableHere) {
        throw new ValidationException(
          row.reason ?? 'source is not available for backup on this host',
        );
      }
      await this.selection.setInclude(input.orgId, update.sourceId, update.include, now);
    }
    return this.list.execute({ orgId: input.orgId });
  }
}
