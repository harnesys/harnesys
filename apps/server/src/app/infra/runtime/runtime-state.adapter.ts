import type { CommitMeta, Event, Snapshot } from 'harnesys';
import { codedRunError, InMemoryRuntimeState, RUNTIME_VERSION } from 'harnesys';
import type { Kysely } from 'kysely';
import { kyselyExecutorFor } from '../org-sqlite/org-sqlite-session.ts';
import type { OrgDB } from '../persistence/schema/org-db.ts';
import type { CheckpointSink } from './checkpoint-sink.ts';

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
    private readonly sink: CheckpointSink,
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
    const normalized = await this.normalizeRetrySnapshot(parsed);
    if (normalized.cursor.interrupt === undefined) {
      repairDanglingToolCalls(normalized);
    }
    this.hydrate(normalized);
    return normalized;
  }

  private async normalizeRetrySnapshot(snapshot: Snapshot): Promise<Snapshot> {
    if (snapshot.status === 'idle' || !(await this.isRetriedChildRun())) {
      return snapshot;
    }
    const state = { ...(snapshot.state as Record<string, unknown> | undefined) };
    delete state.$resume;
    return {
      ...snapshot,
      status: 'idle',
      state,
      cursor: { nodes: {} },
      output: null,
    };
  }

  private async isRetriedChildRun(): Promise<boolean> {
    if (this.runId === null) {
      return false;
    }
    const row = await kyselyExecutorFor(this.orgId, this.session)
      .selectFrom('runs')
      .select(['parent_run_id', 'attempt'])
      .where('org_id', '=', this.orgId)
      .where('run_id', '=', this.runId)
      .executeTakeFirst()
      .catch(() => undefined);
    return row !== undefined && row.parent_run_id !== null && row.attempt > 1;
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
    await this.sink.commit(this.sessionId, snapshot, events);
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
      this.sink,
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
