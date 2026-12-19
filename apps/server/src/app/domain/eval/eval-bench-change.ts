import type { EvalEventHubPort } from './eval-event-hub.port.ts';
import type { EvalBenchChange, EvalBenchChangeKind, EvalEventFrame } from './eval-events.ts';

export interface EvalBenchChangeRefs {
  participantId?: string;
  runId?: string;
  trialId?: string;
}

export function buildEvalBenchChange(
  benchId: string,
  kind: EvalBenchChangeKind,
  refs?: EvalBenchChangeRefs,
): EvalBenchChange {
  return {
    benchId,
    kind,
    at: new Date().toISOString(),
    ...(refs?.participantId === undefined ? {} : { participantId: refs.participantId }),
    ...(refs?.runId === undefined ? {} : { runId: refs.runId }),
    ...(refs?.trialId === undefined ? {} : { trialId: refs.trialId }),
  };
}

export function publishEvalBenchChange(
  hub: EvalEventHubPort | undefined,
  orgId: string,
  benchId: string,
  kind: EvalBenchChangeKind,
  refs?: EvalBenchChangeRefs,
): void {
  if (hub === undefined) {
    return;
  }
  try {
    hub.publishChange(orgId, benchId, buildEvalBenchChange(benchId, kind, refs));
  } catch {
    // hub publish failures never fail eval state transitions; clients resync from snapshots
  }
}

export function publishEvalFrames(
  hub: EvalEventHubPort | undefined,
  orgId: string,
  frames: readonly EvalEventFrame[],
): void {
  if (hub === undefined) {
    return;
  }
  for (const frame of frames) {
    try {
      hub.publish(orgId, frame.benchId, frame);
    } catch {
      // hub publish failures never fail store transitions; replay reads DB
    }
  }
}
