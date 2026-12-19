import type {
  EvalEventFrame,
  EvalExperimentReport,
  EvalJsonValue,
  EvalScoreView,
  EvalTrialTrace,
} from '@harnesys/contracts';
import type {
  EvalLabGetTrialTraceResult,
  EvalLabToolTraceEvent,
  EvalLabToolTraceScore,
} from 'harnesys';
import {
  compactText,
  EVAL_LAB_TOOL_MAX_EVENTS,
  EVAL_LAB_TOOL_MAX_SCORES,
} from './eval-lab-tools.compact.ts';

function effectiveScoreSummary(score: EvalScoreView | null): EvalLabToolTraceScore {
  if (score === null) {
    return {
      criterionKey: '',
      effective: null,
      passed: null,
      score: null,
      rationale: '',
      evidence: null,
    };
  }
  return {
    criterionKey: score.criterionKey,
    effective: {
      graderKind: score.graderKind,
      graderId: score.graderId,
      graderVersion: score.graderVersion,
      passed: score.passed,
      score: score.score,
      confidence: score.confidence,
    },
    passed: score.passed,
    score: score.score,
    rationale: compactText(score.rationale, 500),
    evidence: compactEvidence(score.evidence),
  };
}

function compactEvidence(evidence: EvalJsonValue): string | null {
  if (evidence === null) {
    return null;
  }
  try {
    const text = JSON.stringify(evidence);
    return text === undefined ? null : compactText(text, 400);
  } catch {
    return null;
  }
}

function compactTraceEvent(frame: EvalEventFrame): EvalLabToolTraceEvent {
  const event = frame.event;
  const base: EvalLabToolTraceEvent = {
    seq: frame.seq,
    type: event.type,
    at: frame.at,
    ...(frame.caseId === undefined ? {} : { caseId: frame.caseId }),
    ...(frame.repeatIndex === undefined ? {} : { repeatIndex: frame.repeatIndex }),
  };
  if (event.type === 'tool.started') {
    return { ...base, toolName: event.name };
  }
  if (event.type === 'tool.completed') {
    return { ...base, toolName: event.name, ok: event.ok };
  }
  if (event.type === 'text.delta' || event.type === 'reasoning.delta') {
    return { ...base, text: compactText(event.text, 200) };
  }
  if (event.type === 'run.completed') {
    return { ...base, text: compactText(event.finalText, 200) };
  }
  if (event.type === 'run.failed') {
    return { ...base, code: event.code, text: compactText(event.message, 200) };
  }
  if (event.type === 'run.cancelled' || event.type === 'run.timedOut') {
    return { ...base, text: compactText(event.reason, 200) };
  }
  if (event.type === 'run.notice') {
    return { ...base, code: event.code, text: compactText(event.message, 200) };
  }
  return base;
}

export function compactTrialTrace(
  trace: EvalTrialTrace,
  variantId: string | null,
  hints: { kind: string; message: string; count: number; trialIds: string[] }[],
): EvalLabGetTrialTraceResult {
  const latestRun = trace.trial.latestRun;
  const scores: EvalLabToolTraceScore[] = trace.scores.criteria
    .slice(0, EVAL_LAB_TOOL_MAX_SCORES)
    .map((criterion) => {
      const effective = effectiveScoreSummary(criterion.effective);
      return {
        ...effective,
        criterionKey: criterion.criterionKey,
      };
    });
  return {
    trial: {
      id: trace.trial.id,
      caseId: trace.trial.caseId,
      repeatIndex: trace.trial.repeatIndex,
      participantId: trace.trial.participantId,
      variantId,
      runId: latestRun?.id ?? null,
      status: latestRun?.status ?? null,
      error: latestRun?.error ?? null,
      finalText:
        latestRun?.finalText === null || latestRun?.finalText === undefined
          ? null
          : compactText(latestRun.finalText, 4000),
    },
    scores,
    diagnosis: {
      taxonomy: trace.diagnosis.taxonomy.slice(0, 12).map((entry) => ({
        code: entry.code,
        evidence: entry.evidence.slice(0, 5).map((item) => compactText(item, 200)),
      })),
      hints: hints.slice(0, 10).map((hint) => ({
        kind: hint.kind,
        message: compactText(hint.message, 300),
        count: hint.count,
        trialIds: hint.trialIds.slice(0, 5),
      })),
    },
    events: trace.events.slice(0, EVAL_LAB_TOOL_MAX_EVENTS).map(compactTraceEvent),
  };
}

export function variantIdForParticipant(report: EvalExperimentReport, participantId: string) {
  const participant = report.participants.find((item) => item.id === participantId);
  return participant?.target.kind === 'variant' ? participant.target.variantId : null;
}
