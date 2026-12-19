import {
  type EvalEventFrame,
  type EvalStreamEvent,
  type EvalTimelineDivergence,
  type EvalTrialPhase,
  EvalTrialPhaseSchema,
  type EvalTrialTimeline,
} from '@harnesys/contracts';

type EvalToolStreamEvent = Extract<EvalStreamEvent, { type: 'tool.started' | 'tool.completed' }>;

const EDIT_MARKERS = [
  'edit',
  'write',
  'create',
  'patch',
  'apply',
  'delete',
  'move',
  'rename',
  'replace',
  'insert',
];
const VERIFY_MARKERS = ['bash', 'shell', 'exec', 'command', 'run', 'test', 'terminal', 'cmd'];

function toolPhaseOf(name: string): EvalTrialPhase {
  const lower = name.toLowerCase();
  if (EDIT_MARKERS.some((marker) => lower.includes(marker))) {
    return 'edit';
  }
  if (VERIFY_MARKERS.some((marker) => lower.includes(marker))) {
    return 'verify';
  }
  return 'explore';
}

export function phaseOfEvent(event: EvalStreamEvent): EvalTrialPhase {
  switch (event.type) {
    case 'run.failed':
    case 'run.cancelled':
    case 'run.timedOut':
      return 'failed';
    case 'run.completed':
    case 'text.delta':
    case 'reasoning.delta':
      return 'respond';
    case 'tool.started':
    case 'tool.completed':
      return toolPhaseOf(event.name);
    default:
      return 'understand';
  }
}

export function isToolEvent(event: EvalStreamEvent): event is EvalToolStreamEvent {
  return event.type === 'tool.started' || event.type === 'tool.completed';
}

function isDeltaEvent(event: EvalStreamEvent): boolean {
  return event.type === 'text.delta' || event.type === 'reasoning.delta';
}

function frameTimestamp(frame: EvalEventFrame): number | null {
  const parsed = Date.parse(frame.at);
  return Number.isFinite(parsed) ? parsed : null;
}

export function sortedFrames(events: readonly EvalEventFrame[]): EvalEventFrame[] {
  return [...events].sort((left, right) => left.seq - right.seq);
}

function framePhase(
  frame: EvalEventFrame,
  index: number,
  firstToolIndex: number,
  lastToolIndex: number,
  lastToolPhase: EvalTrialPhase | null,
): EvalTrialPhase {
  const event = frame.event;
  if (
    event.type === 'run.failed' ||
    event.type === 'run.cancelled' ||
    event.type === 'run.timedOut'
  ) {
    return 'failed';
  }
  if (isToolEvent(event)) {
    return toolPhaseOf(event.name);
  }
  if (event.type === 'run.completed') {
    return 'respond';
  }
  if (
    index > lastToolIndex &&
    (isDeltaEvent(event) || event.type === 'usage' || event.type === 'run.notice')
  ) {
    return 'respond';
  }
  if (index < firstToolIndex) {
    return 'understand';
  }
  return lastToolPhase ?? 'understand';
}

interface PhaseAccumulator {
  events: number;
  steps: number;
  wallTimeMs: number;
  toolCalls: number;
  toolErrors: number;
}

function emptyPhaseStats(): Map<EvalTrialPhase, PhaseAccumulator> {
  const stats = new Map<EvalTrialPhase, PhaseAccumulator>();
  for (const phase of EvalTrialPhaseSchema.options) {
    stats.set(phase, { events: 0, steps: 0, wallTimeMs: 0, toolCalls: 0, toolErrors: 0 });
  }
  return stats;
}

function toolBounds(ordered: readonly EvalEventFrame[]): {
  firstToolIndex: number;
  lastToolIndex: number;
} {
  let firstToolIndex = ordered.length;
  let lastToolIndex = -1;
  for (const [index, frame] of ordered.entries()) {
    if (!isToolEvent(frame.event)) {
      continue;
    }
    if (firstToolIndex === ordered.length) {
      firstToolIndex = index;
    }
    lastToolIndex = index;
  }
  return { firstToolIndex, lastToolIndex };
}

function applyEventMetrics(
  entry: PhaseAccumulator,
  event: EvalStreamEvent,
  seenToolStarts: Set<string>,
): void {
  entry.events += 1;
  if (event.type === 'usage') {
    entry.steps += 1;
  }
  if (event.type === 'tool.started' && !seenToolStarts.has(event.toolCallId)) {
    seenToolStarts.add(event.toolCallId);
    entry.toolCalls += 1;
  }
  if (event.type === 'tool.completed' && !event.ok) {
    entry.toolErrors += 1;
  }
}

function addIntervalWallTime(
  stats: ReadonlyMap<EvalTrialPhase, PhaseAccumulator>,
  phases: readonly EvalTrialPhase[],
  ordered: readonly EvalEventFrame[],
  index: number,
): void {
  if (index === 0) {
    return;
  }
  const previousFrame = ordered[index - 1];
  const currentFrame = ordered[index];
  if (previousFrame === undefined || currentFrame === undefined) {
    return;
  }
  const previous = frameTimestamp(previousFrame);
  const current = frameTimestamp(currentFrame);
  if (previous === null || current === null || current < previous) {
    return;
  }
  const previousPhase = phases[index - 1];
  const previousEntry = previousPhase === undefined ? undefined : stats.get(previousPhase);
  if (previousEntry !== undefined) {
    previousEntry.wallTimeMs += current - previous;
  }
}

function timelineResult(
  stats: ReadonlyMap<EvalTrialPhase, PhaseAccumulator>,
  totalEvents: number,
): EvalTrialTimeline {
  const phaseList = [...stats.entries()].map(([phase, value]) => ({ phase, ...value }));
  return {
    phases: phaseList,
    totalEvents,
    steps: phaseList.reduce((sum, entry) => sum + entry.steps, 0),
    wallTimeMs: phaseList.reduce((sum, entry) => sum + entry.wallTimeMs, 0),
    toolCalls: phaseList.reduce((sum, entry) => sum + entry.toolCalls, 0),
    toolErrors: phaseList.reduce((sum, entry) => sum + entry.toolErrors, 0),
  };
}

export function summarizeEvalTrialTimeline(events: readonly EvalEventFrame[]): EvalTrialTimeline {
  const ordered = sortedFrames(events);
  const stats = emptyPhaseStats();
  if (ordered.length === 0) {
    return timelineResult(stats, 0);
  }
  const bounds = toolBounds(ordered);
  const seenToolStarts = new Set<string>();
  let lastToolPhase: EvalTrialPhase | null = null;
  const phases: EvalTrialPhase[] = [];
  for (const [index, frame] of ordered.entries()) {
    const phase = framePhase(
      frame,
      index,
      bounds.firstToolIndex,
      bounds.lastToolIndex,
      lastToolPhase,
    );
    phases.push(phase);
    if (isToolEvent(frame.event)) {
      lastToolPhase = toolPhaseOf(frame.event.name);
    }
    const entry = stats.get(phase);
    if (entry !== undefined) {
      applyEventMetrics(entry, frame.event, seenToolStarts);
      addIntervalWallTime(stats, phases, ordered, index);
    }
  }
  return timelineResult(stats, ordered.length);
}

export function canonicalFingerprint(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'string') {
    return JSON.stringify(value.length > 400 ? value.slice(0, 400) : value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.slice(0, 20).map(canonicalFingerprint).join(',')}]`;
  }
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>)
      .sort()
      .slice(0, 20);
    return `{${keys
      .map(
        (key) =>
          `${JSON.stringify(key)}:${canonicalFingerprint((value as Record<string, unknown>)[key])}`,
      )
      .join(',')}}`;
  }
  return 'value';
}

function eventSignature(frame: EvalEventFrame): string {
  const event = frame.event;
  if (event.type === 'tool.started' || event.type === 'tool.completed') {
    const ok = event.type === 'tool.completed' ? `:${event.ok ? 'ok' : 'fail'}` : '';
    return `${event.type}:${event.name}${ok}`;
  }
  if (event.type === 'run.failed') {
    return `run.failed:${event.code}`;
  }
  if (event.type === 'run.notice') {
    return `run.notice:${event.code}`;
  }
  return event.type;
}

export function findFirstTimelineDivergence(
  leftEvents: readonly EvalEventFrame[],
  rightEvents: readonly EvalEventFrame[],
): EvalTimelineDivergence | null {
  const left = sortedFrames(leftEvents);
  const right = sortedFrames(rightEvents);
  const shared = Math.min(left.length, right.length);
  for (let index = 0; index < shared; index += 1) {
    const leftFrame = left[index];
    const rightFrame = right[index];
    if (leftFrame === undefined || rightFrame === undefined) {
      continue;
    }
    if (eventSignature(leftFrame) !== eventSignature(rightFrame)) {
      return {
        eventIndex: index,
        leftSeq: leftFrame.seq,
        rightSeq: rightFrame.seq,
        reason: `${leftFrame.event.type} vs ${rightFrame.event.type}`,
      };
    }
  }
  if (left.length === right.length) {
    return null;
  }
  const leftExtra = left[shared];
  const rightExtra = right[shared];
  return {
    eventIndex: shared,
    leftSeq: leftExtra?.seq ?? null,
    rightSeq: rightExtra?.seq ?? null,
    reason: left.length > right.length ? 'left_longer' : 'right_longer',
  };
}
