import { Injectable } from '@harnesys/brix';
import {
  type ThreadExportEvent,
  type ThreadExportPlan,
  ThreadExportReaderPort,
  type ThreadExportRun,
  type ThreadExportSnapshot,
} from '../../domain/thread/thread-export-reader.port.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import { PersistenceProvider } from '../persistence/persistence-provider.ts';

@Injectable()
export class ThreadExportReaderAdapter extends ThreadExportReaderPort {
  constructor(private readonly provider: PersistenceProvider) {
    super();
  }

  async readEvents(orgId: string, threadId: string): Promise<ThreadExportEvent[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('run_events')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .orderBy('thread_seq', 'asc')
      .execute();
    return rows.map((row) => ({
      threadSeq: row.thread_seq,
      runId: row.run_id,
      seq: row.seq,
      type: row.type,
      timestamp: row.timestamp,
      metadata: row.metadata,
      conversational: row.conversational === 1,
      clientEventId: row.client_event_id,
    }));
  }

  async readRuns(orgId: string, threadId: string): Promise<ThreadExportRun[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('runs')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .execute();
    return rows.map((row) => ({
      runId: row.run_id,
      threadId: row.thread_id,
      agentId: row.agent_id,
      agentName: row.agent_name,
      status: row.status,
      interruptId: row.interrupt_id,
      waitFireAt: row.wait_fire_at,
      parentRunId: row.parent_run_id,
      attempt: row.attempt,
      leaseInstanceId: row.lease_instance_id,
      leaseExpiresAt: row.lease_expires_at,
      leaseEpoch: row.lease_epoch,
      lastSeq: row.last_seq,
      startedByUserId: row.started_by_user_id,
      via: row.via,
      onNodeId: row.on_node_id,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async readSnapshots(orgId: string, threadId: string): Promise<ThreadExportSnapshot[]> {
    const session = await this.provider.openOrg(orgId);
    const rows = await kyselyExecutorFor(orgId, session)
      .selectFrom('run_snapshots as snapshot')
      .innerJoin('runs', (join) =>
        join
          .onRef('runs.run_id', '=', 'snapshot.run_id')
          .onRef('runs.org_id', '=', 'snapshot.org_id'),
      )
      .select([
        'snapshot.run_id',
        'snapshot.session_id',
        'snapshot.status',
        'snapshot.runtime_version',
        'snapshot.updated_at',
        'snapshot.snapshot',
      ])
      .where('runs.org_id', '=', orgId)
      .where('runs.thread_id', '=', threadId)
      .execute();
    return rows.map((row) => ({
      runId: row.run_id,
      sessionId: row.session_id,
      status: row.status,
      runtimeVersion: row.runtime_version,
      updatedAt: row.updated_at,
      snapshot: row.snapshot,
    }));
  }

  async readPlan(orgId: string, threadId: string): Promise<ThreadExportPlan | null> {
    const session = await this.provider.openOrg(orgId);
    const row = await kyselyExecutorFor(orgId, session)
      .selectFrom('thread_plans')
      .selectAll()
      .where('org_id', '=', orgId)
      .where('thread_id', '=', threadId)
      .executeTakeFirst();
    return row === undefined
      ? null
      : { snapshot: row.snapshot_json, createdAt: row.created_at, updatedAt: row.updated_at };
  }
}
