import type { PendingSessionEvent } from 'harnesys';
import type { RunWriteExecutor } from './run-append-context.ts';

export async function stampFinalAnswer(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  events: PendingSessionEvent[],
): Promise<PendingSessionEvent[]> {
  if (!events.some((event) => event.type === 'run.completed')) {
    return events;
  }
  const fallback = await lastUsageText(executor, orgId, runId, events);
  return events.map((event) => {
    if (event.type !== 'run.completed') {
      return event;
    }
    const text = (event as { text?: string }).text ?? fallback;
    return text === undefined ? event : ({ ...event, text } as PendingSessionEvent);
  });
}

async function lastUsageText(
  executor: RunWriteExecutor,
  orgId: string,
  runId: string,
  events: PendingSessionEvent[],
): Promise<string | undefined> {
  for (let index = events.length - 1; index >= 0; index -= 1) {
    const event = events[index];
    if (event?.type === 'model.usage') {
      const text = (event as { text?: string }).text;
      if (typeof text === 'string' && text.length > 0) {
        return text;
      }
    }
  }
  const rows = await executor
    .selectFrom('run_events')
    .select('metadata')
    .where('org_id', '=', orgId)
    .where('run_id', '=', runId)
    .where('run_id', 'is not', null)
    .orderBy('seq', 'desc')
    .limit(20)
    .execute();
  for (const row of rows) {
    if (!row.metadata) {
      continue;
    }
    try {
      const meta = JSON.parse(row.metadata) as Record<string, unknown>;
      if (typeof meta.text === 'string' && meta.text.length > 0) {
        return meta.text;
      }
    } catch {
      // skip malformed metadata
    }
  }
  return undefined;
}
