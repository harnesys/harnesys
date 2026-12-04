import type { SessionEvent } from '@harnesys/studio-shared';
import { threadWakeView } from '@harnesys/studio-shared';
import { spawnTaskText } from '@/entities/session';

type SpawnedEvent = SessionEvent & { type: 'agent.spawned' };

export interface SpawnFallbackReport {
  status: string;
  body: string;
}

export interface SpawnFallback {
  event: SpawnedEvent;
  taskText?: string;
  report?: SpawnFallbackReport;
}

export function spawnFallback(events: SessionEvent[], spawnId: string): SpawnFallback | null {
  const event = events.find(
    (item): item is SpawnedEvent => item.type === 'agent.spawned' && item.spawnId === spawnId,
  );
  if (event === undefined) {
    return null;
  }
  const taskText = spawnTaskText(event.taskInput);
  const report = backgroundReport(events, spawnId);
  return {
    event,
    ...(taskText === undefined ? {} : { taskText }),
    ...(report === null ? {} : { report }),
  };
}

function backgroundReport(events: SessionEvent[], spawnId: string): SpawnFallbackReport | null {
  for (const event of events) {
    if (event.type !== 'user') {
      continue;
    }
    const view = threadWakeView(event.text, event.origin);
    if (view?.kind === 'background' && view.code === spawnId) {
      return { status: view.status, body: view.body };
    }
  }
  return null;
}
