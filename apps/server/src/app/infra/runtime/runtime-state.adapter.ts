import type { CommitMeta, Event, Snapshot } from 'harnesys';
import { codedRunError, InMemoryRuntimeState, RUNTIME_VERSION } from 'harnesys';
import type { Kysely } from 'kysely';
import type { OrgTransactionPort } from '../../domain/persistence/org-transaction.port.ts';
import { writeExecutorFor } from '../org-sqlite/org-executor.ts';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';

const TERMINAL_STATUS = new Set<string>(['completed', 'failed', 'cancelled']);

interface SnapshotMessage {
  role: string;
  toolCalls?: Array<{ id: string; name?: string }>;
  toolCallId?: string;
  [key: string]: unknown;
}

function repairAssistantRow(rows: SnapshotMessage[], atIndex: number): number {
  const row = rows[atIndex];
  if (row === undefined || row.role !== 'assistant' || !Array.isArray(row.toolCalls)) {
    return 0;
  }
  const pending = new Set(row.toolCalls.map((call) => call.id));
  for (let j = atIndex + 1; j < rows.length && pending.size > 0; j++) {
    const next = rows[j];
    if (next?.role === 'assistant') {
      break;
    }
    if (next?.role === 'tool' && next.toolCallId !== undefined) {
      pending.delete(next.toolCallId);
    }
  }
  let repaired = 0;
  let index = atIndex;
  for (const id of pending) {
    const call = row.toolCalls.find((item) => item.id === id);
    rows.splice(index + 1, 0, {
      role: 'tool',
      toolCallId: id,
      ...(call?.name !== undefined ? { name: call.name } : {}),
      content: JSON.stringify({
        error: 'interrupted before execution; re-issue the call if needed',
      }),
    });
    repaired += 1;
    index += 1;
  }
  return repaired;
}

export function repairDanglingToolCalls(snapshot: Snapshot): number {
  const messages = snapshot.state?.messages;
  if (!Array.isArray(messages)) {
    return 0;
  }
  const rows = messages as SnapshotMessage[];
  let repaired = 0;
  for (let i = 0; i < rows.length; i++) {
    const added = repairAssistantRow(rows, i);
    repaired += added;
    i += added;
  }
  return repaired;
}

export interface RuntimeStateSession {
  readonly kysely: Kysely<OrgDB>;
  readonly kyselyReader: Kysely<OrgDB>;
}

export class RuntimeStateStore extends InMemoryRuntimeState {
  private readonly childStates = new Map<string, RuntimeStateStore>();

  constructor(
    private readonly orgId: string,
    sessionId: string,
    private readonly runId: string | null,
    private readonly session: RuntimeStateSession,
    private readonly transactions: OrgTransactionPort,
  ) {
    super(sessionId);
  }

  override async load(): Promise<Snapshot | null> {
    const memory = await super.load();
    if (memory !== null || this.runId === null) {
      return memory;
    }
    const row = await this.readRow();
    if (row === undefined) {
      return null;
    }
    const parsed = this.parseRow(row);
    if (parsed === null) {
      return null;
    }
    if (parsed.cursor.interrupt === undefined) {
      repairDanglingToolCalls(parsed);
    }
    this.hydrate(parsed);
    return parsed;
  }

  private parseRow(row: { snapshot: string }): Snapshot | null {
    let parsed: Snapshot;
    try {
      parsed = JSON.parse(row.snapshot) as Snapshot;
    } catch {
      throw codedRunError('snapshot_version', 'stored run snapshot is corrupted');
    }
    if (parsed.runtimeVersion === 'seed') {
      return null;
    }
    if (parsed.runtimeVersion !== RUNTIME_VERSION) {
      throw codedRunError(
        'snapshot_version',
        `snapshot runtimeVersion ${parsed.runtimeVersion} is not supported (expected ${RUNTIME_VERSION})`,
      );
    }
    return parsed;
  }

  override async commit(
    snapshot: Snapshot,
    events: readonly Event[],
    meta: CommitMeta,
  ): Promise<void> {
    await super.commit(snapshot, events, meta);
    if (this.runId === null || snapshot.runId !== this.runId) {
      return;
    }
    if (snapshot.runtimeVersion === 'seed') {
      return;
    }
    await this.transactions.runInTransaction(this.orgId, async () => {
      if (TERMINAL_STATUS.has(snapshot.status)) {
        await writeExecutorFor(this.orgId, this.session)
          .deleteFrom('run_snapshots')
          .where('org_id', '=', this.orgId)
          .where('run_id', '=', snapshot.runId)
          .execute();
        return;
      }
      const values = {
        org_id: this.orgId,
        run_id: snapshot.runId,
        session_id: this.sessionId,
        snapshot: JSON.stringify(snapshot),
        status: snapshot.status,
        runtime_version: snapshot.runtimeVersion,
        updated_at: Date.now(),
      };
      await writeExecutorFor(this.orgId, this.session)
        .insertInto('run_snapshots')
        .values(values)
        .onConflict((conflict) =>
          conflict.columns(['org_id', 'run_id']).doUpdateSet({
            session_id: values.session_id,
            snapshot: values.snapshot,
            status: values.status,
            runtime_version: values.runtime_version,
            updated_at: values.updated_at,
          }),
        )
        .execute();
    });
  }

  override child(spawnId: string): RuntimeStateStore {
    const existing = this.childStates.get(spawnId);
    if (existing) {
      return existing;
    }
    const child = new RuntimeStateStore(
      this.orgId,
      `${this.sessionId}:${spawnId}`,
      spawnId,
      this.session,
      this.transactions,
    );
    this.childStates.set(spawnId, child);
    return child;
  }

  private readRow(): Promise<{ snapshot: string } | undefined> {
    if (this.runId === null) {
      return Promise.resolve(undefined);
    }
    return kyselyExecutorFor(this.orgId, this.session)
      .selectFrom('run_snapshots')
      .select('snapshot')
      .where('org_id', '=', this.orgId)
      .where('run_id', '=', this.runId)
      .where('session_id', '=', this.sessionId)
      .executeTakeFirst();
  }
}
