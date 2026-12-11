import { Injectable } from '@harnesys/brix';
import type { Source } from '@harnesys/contracts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { sourceCapabilities } from '../../domain/source/source-capabilities.ts';
import type { SourceRecord } from '../../domain/source/source-registry.port.ts';
import { type PublicSourcePath, toPublicSource } from './to-public-source.ts';

@Injectable()
export class SourceViewMapper {
  constructor(private readonly machineConfig: MachineConfigPort) {}

  toPublicSource(
    row: SourceRecord,
    updatedAt?: string,
    sourcePath?: PublicSourcePath | null,
  ): Source {
    return {
      ...toPublicSource(row, updatedAt, sourcePath),
      capabilities: sourceCapabilities(row.distribution, {
        localHostId: this.machineConfig.get().id,
      }),
    };
  }
}
