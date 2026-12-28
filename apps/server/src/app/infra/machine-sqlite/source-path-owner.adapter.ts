import { Injectable } from '@harnesys/brix';
import { sql } from 'kysely';
import { SourcePathOwnedByOtherOrgException } from '../../domain/source/source-path.error.ts';
import {
  type SourcePathOwner,
  SourcePathOwnerPort,
} from '../../domain/source/source-path-owner.port.ts';
import { MachinePersistenceProvider } from '../persistence/persistence-provider.ts';
import {
  runMachineTransaction,
  withMachineExecutor,
} from '../persistence/transaction/machine-transaction.store.ts';

@Injectable()
export class SourcePathOwnerAdapter extends SourcePathOwnerPort {
  constructor(private readonly machine: MachinePersistenceProvider) {
    super();
  }

  async claim(pathKey: string, orgId: string, sourceId: string, hostId: string): Promise<void> {
    await runMachineTransaction(this.machine, async (executor) => {
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const claimed = await executor
          .insertInto('source_path_owners')
          .values({ host_id: hostId, path_key: pathKey, org_id: orgId, source_id: sourceId })
          .onConflict((conflict) =>
            conflict
              .columns(['host_id', 'path_key'])
              .doUpdateSet({ source_id: sql`excluded.source_id` })
              .where(sql<boolean>`source_path_owners.org_id = excluded.org_id`),
          )
          .returning('org_id')
          .executeTakeFirst();
        if (claimed !== undefined) {
          return;
        }
        const owner = await executor
          .selectFrom('source_path_owners')
          .select('org_id')
          .where('host_id', '=', hostId)
          .where('path_key', '=', pathKey)
          .executeTakeFirst();
        if (owner !== undefined) {
          throw new SourcePathOwnedByOtherOrgException(pathKey, owner.org_id);
        }
      }
      throw new SourcePathOwnedByOtherOrgException(pathKey, 'unknown');
    });
  }

  async release(pathKey: string, hostId: string): Promise<void> {
    await runMachineTransaction(this.machine, async (executor) => {
      await executor
        .deleteFrom('source_path_owners')
        .where('host_id', '=', hostId)
        .where('path_key', '=', pathKey)
        .execute();
    });
  }

  async releaseByOrg(orgId: string): Promise<void> {
    await runMachineTransaction(this.machine, async (executor) => {
      await executor.deleteFrom('source_path_owners').where('org_id', '=', orgId).execute();
    });
  }

  async findOwner(pathKey: string, hostId: string): Promise<SourcePathOwner | null> {
    return await withMachineExecutor(this.machine, async (executor) => {
      const row = await executor
        .selectFrom('source_path_owners')
        .selectAll()
        .where('host_id', '=', hostId)
        .where('path_key', '=', pathKey)
        .executeTakeFirst();
      return row
        ? { hostId: row.host_id, pathKey: row.path_key, orgId: row.org_id, sourceId: row.source_id }
        : null;
    });
  }
}
