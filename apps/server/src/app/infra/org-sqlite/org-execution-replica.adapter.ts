import { Injectable } from '@harnesys/brix';
import type { OrgExecutionSnapshot } from '@harnesys/contracts';
import {
  OrgExecutionReplicaPort,
  type ReplicaApplyResult,
} from '../../domain/fleet/org-execution-replica.port.ts';
import {
  decideSnapshotApply,
  isReplicaReadyForRevision,
} from '../../domain/fleet/org-execution-snapshot.apply.ts';
import { orgTransactions } from '../../domain/persistence/transaction-context.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';
import { writeExecutorFor } from './org-executor.ts';
import { kyselyExecutorFor } from './org-sqlite-session.ts';

@Injectable()
export class OrgExecutionReplicaAdapter extends OrgExecutionReplicaPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async apply(orgId: string, snapshot: OrgExecutionSnapshot): Promise<ReplicaApplyResult> {
    const decision = decideSnapshotApply(snapshot);
    return await orgTransactions().runInTransaction(
      orgId,
      async () => {
        await this.provider.openOrg(orgId);
        const now = new Date().toISOString();
        const payloadJson =
          decision.status === 'accepted' && decision.snapshot
            ? JSON.stringify(decision.snapshot)
            : JSON.stringify(snapshot);
        const schemaVersion =
          decision.snapshot?.schemaVersion ??
          (typeof snapshot.schemaVersion === 'number' ? snapshot.schemaVersion : 0);
        const values = {
          revision: decision.revision,
          schema_version: schemaVersion,
          status: decision.status,
          payload_json: payloadJson,
          accepted_at: now,
        };
        await writeExecutorFor(orgId)
          .insertInto('org_execution_replica')
          .values({ org_id: orgId, ...values })
          .onConflict((conflict) => conflict.columns(['org_id']).doUpdateSet(values))
          .execute();
        return {
          status: decision.status,
          revision: decision.revision,
          ...(decision.reason ? { reason: decision.reason } : {}),
        };
      },
      'replica apply',
    );
  }

  async get(orgId: string): Promise<OrgExecutionSnapshot | null> {
    const row = await this.findRow(orgId);
    if (row?.status !== 'accepted') {
      return null;
    }
    const decision = decideSnapshotApply(JSON.parse(row.payload_json));
    return decision.snapshot;
  }

  async acceptedRevision(orgId: string): Promise<number | null> {
    const row = await this.findRow(orgId);
    if (row?.status !== 'accepted') {
      return null;
    }
    return row.revision;
  }

  async isCompatible(orgId: string): Promise<boolean> {
    return (await this.acceptedRevision(orgId)) !== null;
  }

  async isReadyForRevision(orgId: string, configRevision: number): Promise<boolean> {
    const row = await this.findRow(orgId);
    if (!row) {
      return false;
    }
    return isReplicaReadyForRevision(
      { revision: row.revision, status: row.status as 'accepted' | 'incompatible' },
      configRevision,
    );
  }

  private async findRow(orgId: string): Promise<
    | {
        revision: number;
        status: string;
        payload_json: string;
      }
    | undefined
  > {
    const session = await this.provider.openOrg(orgId);
    return await kyselyExecutorFor(orgId, session)
      .selectFrom('org_execution_replica')
      .select(['revision', 'status', 'payload_json'])
      .where('org_id', '=', orgId)
      .executeTakeFirst();
  }
}
