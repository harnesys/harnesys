import {
  type EvalBenchChange,
  EvalBenchChangeSchema,
  type EvalEventFrame,
  EvalEventFrameSchema,
  type EvalRunStats,
  type EvalStreamEvent,
} from '@harnesys/contracts';

const MAX_TRANSCRIPT_ITEMS = 300;

export interface EvalTextItem {
  kind: 'text';
  id: string;
  text: string;
}

export interface EvalReasoningItem {
  kind: 'reasoning';
  id: string;
  text: string;
}

export type EvalToolStatus = 'running' | 'ok' | 'error';

export interface EvalToolItem {
  kind: 'tool';
  id: string;
  toolCallId: string;
  name: string;
  input?: unknown;
  output?: unknown;
  error?: string;
  status: EvalToolStatus;
}

export interface EvalNoticeItem {
  kind: 'notice';
  id: string;
  code: string;
  message: string;
}

export type EvalTranscriptItem = EvalTextItem | EvalReasoningItem | EvalToolItem | EvalNoticeItem;

export interface EvalRunTranscript {
  items: EvalTranscriptItem[];
  stats: EvalRunStats | null;
  finalText: string | null;
  terminal: EvalStreamEvent | null;
}

export interface EvalStreamState {
  lastSeq: number;
  pending: Map<number, EvalEventFrame>;
  runs: Record<string, EvalRunTranscript>;
}

export type EvalStreamStatus = 'connecting' | 'open' | 'error';

interface FrameAction {
  type: 'frame';
  frame: EvalEventFrame;
}

interface ResyncAction {
  type: 'resync';
  seq: number;
}

interface ResetAction {
  type: 'reset';
  seq: number;
}

export type EvalStreamAction = FrameAction | ResyncAction | ResetAction;

function emptyTranscript(): EvalRunTranscript {
  return { items: [], stats: null, finalText: null, terminal: null };
}

export function createEvalStreamState(initialSeq: number): EvalStreamState {
  return { lastSeq: initialSeq, pending: new Map(), runs: {} };
}

function trimItems(items: EvalTranscriptItem[]): EvalTranscriptItem[] {
  if (items.length <= MAX_TRANSCRIPT_ITEMS) {
    return items;
  }
  return items.slice(items.length - MAX_TRANSCRIPT_ITEMS);
}

function appendDelta(
  items: EvalTranscriptItem[],
  kind: 'text' | 'reasoning',
  seq: number,
  text: string,
): EvalTranscriptItem[] {
  if (text === '') {
    return items;
  }
  const last = items[items.length - 1];
  if (last && last.kind === kind) {
    const nextItem: EvalTextItem | EvalReasoningItem = { ...last, text: last.text + text };
    return trimItems([...items.slice(0, -1), nextItem]);
  }
  const item: EvalTextItem | EvalReasoningItem = { kind, id: `${kind}-${seq}`, text };
  return trimItems([...items, item]);
}

function applyToolStarted(
  items: EvalTranscriptItem[],
  event: Extract<EvalStreamEvent, { type: 'tool.started' }>,
): EvalTranscriptItem[] {
  const index = items.findIndex(
    (item) => item.kind === 'tool' && item.toolCallId === event.toolCallId,
  );
  if (index >= 0) {
    const existing = items[index];
    if (existing?.kind !== 'tool') {
      return items;
    }
    const updated: EvalToolItem = {
      ...existing,
      name: event.name,
      ...(event.input !== undefined ? { input: event.input } : {}),
    };
    return [...items.slice(0, index), updated, ...items.slice(index + 1)];
  }
  const item: EvalToolItem = {
    kind: 'tool',
    id: `tool-${event.toolCallId}`,
    toolCallId: event.toolCallId,
    name: event.name,
    status: 'running',
    ...(event.input !== undefined ? { input: event.input } : {}),
  };
  return trimItems([...items, item]);
}

function applyToolCompleted(
  items: EvalTranscriptItem[],
  event: Extract<EvalStreamEvent, { type: 'tool.completed' }>,
): EvalTranscriptItem[] {
  const index = items.findIndex(
    (item) => item.kind === 'tool' && item.toolCallId === event.toolCallId,
  );
  const existing = index >= 0 ? items[index] : undefined;
  const base: EvalToolItem =
    existing && existing.kind === 'tool'
      ? existing
      : {
          kind: 'tool',
          id: `tool-${event.toolCallId}`,
          toolCallId: event.toolCallId,
          name: event.name,
          status: 'running',
        };
  const updated: EvalToolItem = {
    ...base,
    name: event.name,
    status: event.ok ? 'ok' : 'error',
    ...(event.output !== undefined ? { output: event.output } : {}),
    ...(event.ok ? {} : { error: event.error ?? 'Tool failed' }),
  };
  if (index >= 0) {
    return [...items.slice(0, index), updated, ...items.slice(index + 1)];
  }
  return trimItems([...items, updated]);
}

function applyStreamEvent(transcript: EvalRunTranscript, frame: EvalEventFrame): EvalRunTranscript {
  const { event, runStats, seq } = frame;
  const base: EvalRunTranscript = { ...transcript, stats: runStats };
  if (event.type === 'text.delta') {
    return { ...base, items: appendDelta(transcript.items, 'text', seq, event.text) };
  }
  if (event.type === 'reasoning.delta') {
    return { ...base, items: appendDelta(transcript.items, 'reasoning', seq, event.text) };
  }
  if (event.type === 'tool.started') {
    return { ...base, items: applyToolStarted(transcript.items, event) };
  }
  if (event.type === 'tool.completed') {
    return { ...base, items: applyToolCompleted(transcript.items, event) };
  }
  if (event.type === 'run.notice') {
    const item: EvalNoticeItem = {
      kind: 'notice',
      id: `notice-${seq}`,
      code: event.code,
      message: event.message,
    };
    return { ...base, items: trimItems([...transcript.items, item]) };
  }
  if (event.type === 'run.completed') {
    return { ...base, finalText: event.finalText, terminal: event };
  }
  if (
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.timedOut'
  ) {
    return { ...base, terminal: event };
  }
  return base;
}

export function evalStreamReducer(
  state: EvalStreamState,
  action: EvalStreamAction,
): EvalStreamState {
  if (action.type === 'reset') {
    return createEvalStreamState(action.seq);
  }
  if (action.type === 'resync') {
    return { lastSeq: action.seq, pending: new Map(), runs: state.runs };
  }
  const { frame } = action;
  if (frame.seq <= state.lastSeq || state.pending.has(frame.seq)) {
    return state;
  }
  const pending = new Map(state.pending);
  pending.set(frame.seq, frame);
  let lastSeq = state.lastSeq;
  let runs = state.runs;
  while (pending.has(lastSeq + 1)) {
    const next = pending.get(lastSeq + 1);
    if (!next) {
      break;
    }
    pending.delete(lastSeq + 1);
    const current = runs[next.runId] ?? emptyTranscript();
    runs = { ...runs, [next.runId]: applyStreamEvent(current, next) };
    lastSeq += 1;
  }
  return { lastSeq, pending, runs };
}

export function parseEvalFrame(raw: string): EvalEventFrame | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = EvalEventFrameSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}

export function parseEvalChange(raw: string): EvalBenchChange | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = EvalBenchChangeSchema.safeParse(parsed);
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
