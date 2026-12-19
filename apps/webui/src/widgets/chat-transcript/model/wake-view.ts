import {
  type ThreadEventView,
  TRIGGER_HUMAN_ORIGIN,
  threadWakeView,
} from '@harnesys/studio-shared';

export function wakeViewOf(rawText: string, origin: string | undefined): ThreadEventView | null {
  const view = threadWakeView(rawText, origin);
  if (view !== null || origin !== TRIGGER_HUMAN_ORIGIN) {
    return view;
  }
  return {
    kind: 'trigger',
    source: '',
    code: '',
    status: '',
    badge: '',
    at: '',
    title: '',
    fields: [],
    body: rawText,
    instructions: '',
    notes: [],
  };
}
