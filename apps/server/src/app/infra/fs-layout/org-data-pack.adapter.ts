import { Inject, Injectable, Logger } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import {
  type OrgBackupSourceEntry,
  type OrgDataPackInput,
  OrgDataPackPort,
  type OrgDataPackResult,
} from '../../domain/machine/org-data-pack.port.ts';
import { SourcePathLockPort } from '../../domain/source/path-lock.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { withBackupLock } from './org-data-pack.lock.ts';
import { packOrgData } from './org-data-pack.pack.ts';
import { pathExists } from './org-data-pack.paths.ts';
import type { OrgDataPackContext } from './org-data-pack.types.ts';
import { unpackOrgData } from './org-data-pack.unpack.ts';

@Injectable()
export class OrgDataPackAdapter extends OrgDataPackPort {
  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly machineConfig: MachineConfigPort,
    private readonly persistence: PersistenceProvider,
    private readonly locks: SourcePathLockPort,
    @Inject(Logger) private readonly logger: Logger,
  ) {
    super();
  }

  async pack(input: OrgDataPackInput, outPath: string): Promise<OrgDataPackResult | null> {
    const dataDir = this.layout.orgDataDir(input.orgId);
    if (!(await pathExists(dataDir))) {
      return null;
    }
    const ctx = this.context();
    return withBackupLock(ctx, input.orgId, () =>
      packOrgData(ctx, {
        orgId: input.orgId,
        dataDir,
        outPath,
        includeSourceIds: input.includeSourceIds,
      }),
    );
  }

  async unpack(
    orgId: string,
    archivePath: string,
    sources: OrgBackupSourceEntry[],
    originDataDir: string,
    originHostId: string,
    externalRemap?: ReadonlyMap<string, string>,
  ): Promise<void> {
    const ctx = this.context();
    return withBackupLock(ctx, orgId, () =>
      unpackOrgData(ctx, {
        orgId,
        archivePath,
        sources,
        originDataDir,
        originHostId,
        externalRemap,
      }),
    );
  }

  private context(): OrgDataPackContext {
    return {
      layout: this.layout,
      machineConfig: this.machineConfig,
      persistence: this.persistence,
      locks: this.locks,
      logger: this.logger,
    };
  }
}
