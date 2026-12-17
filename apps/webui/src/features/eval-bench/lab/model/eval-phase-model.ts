import type {
  EvalEventFrame,
  EvalPhaseStat,
  EvalTrialPhase,
  EvalTrialTimeline,
} from '@harnesys/contracts';

export const EVAL_PHASES: readonly EvalTrialPhase[] = [
  'understand',
  'explore',
  'edit',
  'verify',
  'respond',
  'failed',
];

export function phaseLabel(phase: EvalTrialPhase): string {
  if (phase === 'understand') {
    return 'Understand';
  }
  if (phase === 'explore') {
    return 'Explore';
  }
  if (phase === 'edit') {
    return 'Edit';
  }
  if (phase === 'verify') {
    return 'Verify';
  }
  if (phase === 'respond') {
    return 'Respond';
  }
  return 'Failed';
}

export function phaseStatOf(
  timeline: EvalTrialTimeline | null,
  phase: EvalTrialPhase,
): EvalPhaseStat | null {
  if (!timeline) {
    return null;
  }
  return timeline.phases.find((entry) => entry.phase === phase) ?? null;
}

export function maxTimelineSteps(timelines: readonly (EvalTrialTimeline | null)[]): number {
  let max = 0;
  for (const timeline of timelines) {
    for (const phase of timeline?.phases ?? []) {
      max = Math.max(max, phase.steps);
    }
  }
  return max;
}

function eventSignature(frame: EvalEventFrame): string {
  const type = frame.event.type;
  if (type === 'tool.started' || type === 'tool.completed') {
    return `${type}:${frame.event.name}`;
  }
  return type;
}

export function firstDivergenceIndex(
  left: readonly EvalEventFrame[],
  right: readonly EvalEventFrame[],
): number | null {
  const leftSorted = [...left].sort((a, b) => a.seq - b.seq);
  const rightSorted = [...right].sort((a, b) => a.seq - b.seq);
  const shared = Math.min(leftSorted.length, rightSorted.length);
  for (let index = 0; index < shared; index += 1) {
    const a = leftSorted[index];
    const b = rightSorted[index];
    if (!a || !b) {
      return index + 1;
    }
    if (eventSignature(a) !== eventSignature(b)) {
      return index + 1;
    }
  }
  return leftSorted.length === rightSorted.length ? null : shared + 1;
}
