import type { EvalEventFrame, EvalTrialArtifact, EvalTrialArtifactView } from '@harnesys/contracts';
import { EVAL_EVENT_REPLAY_PAGE } from '../../domain/eval/eval-policy.ts';
import type { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';

export function toEvalTrialArtifactView(artifact: EvalTrialArtifact): EvalTrialArtifactView {
  return {
    id: artifact.id,
    trialId: artifact.trialId,
    runId: artifact.runId,
    kind: artifact.kind,
    path: artifact.path,
    sha256: artifact.sha256,
    sizeBytes: artifact.sizeBytes,
    contentText: artifact.contentText,
    truncated: artifact.truncated,
    createdAt: artifact.createdAt,
  };
}

export async function loadAllEvalEvents(
  repository: EvalRepositoryPort,
  orgId: string,
  benchId: string,
): Promise<EvalEventFrame[]> {
  const events: EvalEventFrame[] = [];
  let cursor = 0;
  for (;;) {
    const page = await repository.listEventsAfter(orgId, benchId, cursor, EVAL_EVENT_REPLAY_PAGE);
    for (const frame of page) {
      if (frame.seq <= cursor) {
        continue;
      }
      cursor = frame.seq;
      events.push(frame);
    }
    if (page.length < EVAL_EVENT_REPLAY_PAGE) {
      return events;
    }
  }
}
