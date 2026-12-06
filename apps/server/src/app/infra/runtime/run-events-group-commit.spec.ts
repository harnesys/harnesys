import { afterEach, describe, expect, test } from 'bun:test';
import {
  closeHarnesses,
  eventCount,
  eventRows,
  harnessOf,
  lastSeqOf,
  memoryEvent,
  OTHER_RUN_ID,
  RUN_ID,
  registerCheckpoint,
  seqEvent,
  snapshotCount,
  stepEvent,
  THREAD_ID,
  userEvent,
} from './run-events-group-commit.fixture.ts';

describe('RunEventGroupCommit', () => {
  afterEach(closeHarnesses);

  test('flushes two ops of the same run in one transaction with sequential seqs', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one')]);
    const second = store.append(RUN_ID, 0, [userEvent('two')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.seq).toBe(1);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(storedSecond?.[0]?.seq).toBe(2);
    expect(storedSecond?.[0]?.threadSeq).toBe(2);
    expect(storedSecond?.[0]?.runId).toBe(RUN_ID);
    expect(eventRows(sqlite)).toEqual([
      { seq: 1, type: 'user', text: 'one' },
      { seq: 2, type: 'user', text: 'two' },
    ]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(2);
  });

  test('rejects a stale lease epoch while another run in the same flush commits', async () => {
    const { store, sqlite } = harnessOf();
    const stale = store.append(RUN_ID, 7, [userEvent('stale')]);
    const fresh = store.append(OTHER_RUN_ID, 0, [userEvent('fresh')]);
    await expect(stale).rejects.toMatchObject({
      code: 'lease_stale',
      message: `run ${RUN_ID} not executable by epoch 7`,
    });
    const stored = await fresh;
    expect(stored?.[0]?.seq).toBe(1);
    expect(eventCount(sqlite)).toBe(1);
  });

  test('a duplicate clientEventId in the same flush returns the existing event', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.append(RUN_ID, 0, [userEvent('one', 'client-1')]);
    const second = store.append(RUN_ID, 0, [userEvent('duplicate', 'client-1')]);
    const [storedFirst, storedSecond] = await Promise.all([first, second]);
    expect(storedFirst?.[0]?.threadSeq).toBe(1);
    expect(JSON.stringify(storedSecond?.[0])).toBe(JSON.stringify(storedFirst?.[0]));
    expect(eventCount(sqlite)).toBe(1);
  });

  test('a replayed event with the same seq and payload resolves to the stored row', async () => {
    const { store, sqlite } = harnessOf();
    const [first] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 4)]);
    const [replay] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 4)]);
    expect(first?.seq).toBe(4);
    expect(JSON.stringify(replay)).toBe(JSON.stringify(first));
    expect(eventCount(sqlite)).toBe(1);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(4);
  });

  test('a pre-assigned seq taken by a different event in the same flush rejects that op', async () => {
    const { store, sqlite } = harnessOf();
    const first = store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 11)]);
    const second = store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('different', 11)]);
    const [firstResult, secondResult] = await Promise.allSettled([first, second]);
    expect(firstResult).toMatchObject({ status: 'fulfilled' });
    expect(secondResult).toMatchObject({
      status: 'rejected',
      reason: { code: 'run_event_seq_conflict' },
    });
    expect(eventRows(sqlite)).toEqual([{ seq: 11, type: 'user', text: 'one' }]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(11);
  });

  test('a failing op rejects alone while a sibling op for the same run commits', async () => {
    const { store, sqlite } = harnessOf();
    const bad = store.appendForThread('missing-thread', RUN_ID, [userEvent('bad')]);
    const good = store.appendForThread(THREAD_ID, RUN_ID, [userEvent('good')]);
    await expect(bad).rejects.toThrow('thread not found: missing-thread');
    const stored = await good;
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'good', seq: 1 });
    expect(eventCount(sqlite)).toBe(1);
  });

  test('an append whose pre-assigned seq is taken by a stored event gets a fresh seq', async () => {
    const { store, immediate, sqlite } = harnessOf();
    const assigned = store.next(RUN_ID);
    expect(assigned).toBe(1);
    await immediate.appendForThread(THREAD_ID, RUN_ID, [memoryEvent()]);
    const stored = await store.append(RUN_ID, 0, [seqEvent('journal', assigned)]);
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'journal', seq: 2 });
    expect(eventRows(sqlite)).toEqual([
      { seq: 1, type: 'memory', text: null },
      { seq: 2, type: 'user', text: 'journal' },
    ]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(2);
  });

  test('a lease append at a seq taken by the same event with a different engSeq is not fused', async () => {
    const { store, immediate } = harnessOf();
    const assigned = store.next(RUN_ID);
    expect(assigned).toBe(1);
    const [earlier] = await immediate.appendForThread(THREAD_ID, RUN_ID, [stepEvent(1)]);
    expect(earlier).toMatchObject({ type: 'user', text: 'step', seq: 1, engSeq: 1 });
    const stored = await store.append(RUN_ID, 0, [stepEvent(2, assigned)]);
    expect(stored?.[0]).toMatchObject({ type: 'user', text: 'step', seq: 2, engSeq: 2 });
    const rows = await store.listByRun(RUN_ID);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ type: 'user', text: 'step', seq: 1, engSeq: 1 });
    expect(rows[1]).toMatchObject({ type: 'user', text: 'step', seq: 2, engSeq: 2 });
  });

  test('an appendForThread whose seq is taken by a different stored event rejects', async () => {
    const { store, sqlite } = harnessOf();
    const [first] = await store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('one', 3)]);
    expect(first?.seq).toBe(3);
    await expect(
      store.appendForThread(THREAD_ID, RUN_ID, [seqEvent('different', 3)]),
    ).rejects.toMatchObject({
      code: 'run_event_seq_conflict',
      message: `run ${RUN_ID} seq 3 is taken by a different event`,
    });
    expect(eventRows(sqlite)).toEqual([{ seq: 3, type: 'user', text: 'one' }]);
    expect(lastSeqOf(sqlite, RUN_ID)).toBe(3);
  });

  test('flushes a pending checkpoint in the journal transaction', async () => {
    const { store, checkpoints, sqlite } = harnessOf();
    registerCheckpoint(checkpoints, RUN_ID, THREAD_ID, 1);
    await store.appendForThread(THREAD_ID, RUN_ID, [stepEvent(1)]);
    expect(snapshotCount(sqlite, RUN_ID)).toBe(1);
    expect(checkpoints.pendingOf(RUN_ID)).toBeUndefined();
  });

  test('keeps the checkpoint pending when the batch has no matching boundary event', async () => {
    const { store, checkpoints, sqlite } = harnessOf();
    registerCheckpoint(checkpoints, RUN_ID, THREAD_ID, 1);
    await store.appendForThread(THREAD_ID, RUN_ID, [stepEvent(2)]);
    expect(snapshotCount(sqlite, RUN_ID)).toBe(0);
    expect(checkpoints.pendingOf(RUN_ID)?.engSeq).toBe(1);
  });

  test('a failed journal transaction restores the pending checkpoint and rolls back the journal', async () => {
    const { store, checkpoints, sqlite } = harnessOf();
    sqlite.exec('DROP TABLE run_snapshots');
    registerCheckpoint(checkpoints, RUN_ID, THREAD_ID, 1);
    await expect(store.appendForThread(THREAD_ID, RUN_ID, [stepEvent(1)])).rejects.toThrow();
    expect(eventCount(sqlite)).toBe(0);
    expect(checkpoints.pendingOf(RUN_ID)?.engSeq).toBe(1);
  });

  test('a lease-stale journal batch drops the pending checkpoint', async () => {
    const { store, checkpoints, sqlite } = harnessOf();
    registerCheckpoint(checkpoints, RUN_ID, THREAD_ID, 1);
    await expect(store.append(RUN_ID, 7, [stepEvent(1)])).rejects.toMatchObject({
      code: 'lease_stale',
    });
    expect(checkpoints.pendingOf(RUN_ID)).toBeUndefined();
    expect(snapshotCount(sqlite, RUN_ID)).toBe(0);
  });
});
