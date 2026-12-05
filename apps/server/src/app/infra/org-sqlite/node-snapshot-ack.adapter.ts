import { Injectable } from '@harnesys/brix';
import type { SnapshotAckStatus } from '@harnesys/contracts';
import { NodeSnapshotAckPort } from '../../domain/fleet/node-snapshot-ack.port.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class NodeSnapshotAckAdapter extends NodeSnapshotAckPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async record(
    orgId: string,
    nodeId: string,
    revision: number,
    status: SnapshotAckStatus,
  ): Promise<void> {
    const now = new Date().toISOString();
    await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        await writeExecutorFor(orgId)
          .insertInto('node_snapshot_acks')
          .values({ org_id: orgId, node_id: nodeId, revision, status, updated_at: now })
          .onConflict((conflict) =>
            conflict.columns(['org_id', 'node_id']).doUpdateSet({
              revision,
              status,
              updated_at: now,
            }),
          )
          .execute();
      },
      'node snapshot ack',
    );
  }

  async find(
    orgId: string,
    nodeId: string,
  ): Promise<{ revision: number; status: SnapshotAckStatus } | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('node_snapshot_acks')
      .select(['revision', 'status'])
      .where('org_id', '=', orgId)
      .where('node_id', '=', nodeId)
      .executeTakeFirst();
    if (row === undefined) {
      return null;
    }
    return { revision: row.revision, status: row.status as SnapshotAckStatus };
  }

  async isReadyForRevision(orgId: string, nodeId: string, revision: number): Promise<boolean> {
    const ack = await this.find(orgId, nodeId);
    return ack !== null && ack.status === 'accepted' && ack.revision === revision;
  }
}
