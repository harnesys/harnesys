import type { EvalDiagnosisHint } from '@harnesys/contracts';
import { evalTrialOutcome, groupTrialsByCase } from './eval-aggregate-math.ts';
import type {
  EvalAggregateParticipantInput,
  EvalAggregateTrialInput,
} from './eval-aggregate-types.ts';

export const EVAL_AGGREGATE_MAX_HINTS = 20;

export interface EvalAggregateHintContext {
  hints: EvalDiagnosisHint[];
  byParticipant: Map<string, EvalDiagnosisHint[]>;
}

type ParticipantCaseGroups = ReadonlyMap<string, ReadonlyMap<string, EvalAggregateTrialInput[]>>;

function addHint(
  context: EvalAggregateHintContext,
  hint: EvalDiagnosisHint,
  participantIds: string[],
): void {
  if (context.hints.length >= EVAL_AGGREGATE_MAX_HINTS) {
    return;
  }
  const bounded = { ...hint, message: hint.message.slice(0, 400) };
  context.hints.push(bounded);
  for (const participantId of participantIds) {
    const list = context.byParticipant.get(participantId) ?? [];
    list.push(bounded);
    context.byParticipant.set(participantId, list);
  }
}

function errorCodesOf(trials: readonly EvalAggregateTrialInput[]): string[] {
  const codes = new Set<string>();
  for (const trial of trials) {
    const code = trial.latestRun?.error?.code;
    if (code !== undefined && code.length > 0) {
      codes.add(code);
    }
  }
  return [...codes].sort();
}

function outcomesOf(trials: readonly EvalAggregateTrialInput[]) {
  return trials.map((trial) => evalTrialOutcome(trial.latestRun, trial.score));
}

function isStable(trials: readonly EvalAggregateTrialInput[]): boolean {
  const outcomes = outcomesOf(trials);
  return outcomes.every((outcome) => outcome === outcomes[0]);
}

function otherParticipantStable(
  participants: readonly EvalAggregateParticipantInput[],
  groupsByParticipant: ParticipantCaseGroups,
  participantId: string,
  caseId: string,
): boolean {
  return participants.some((other) => {
    if (other.participant.id === participantId) {
      return false;
    }
    const otherTrials = groupsByParticipant.get(other.participant.id)?.get(caseId) ?? [];
    return otherTrials.length >= 2 && isStable(otherTrials);
  });
}

function caseHintEvidence(trials: readonly EvalAggregateTrialInput[]) {
  const errorTrials = trials.filter((trial) => trial.latestRun?.error?.code);
  return {
    outcomes: outcomesOf(trials),
    errorCodes: errorCodesOf(trials),
    errorTrials,
  };
}

interface InstabilityView {
  participants: readonly EvalAggregateParticipantInput[];
  groupsByParticipant: ParticipantCaseGroups;
  context: EvalAggregateHintContext;
}

function addCaseHints(
  entry: EvalAggregateParticipantInput,
  caseId: string,
  trials: readonly EvalAggregateTrialInput[],
  view: InstabilityView,
): void {
  if (trials.length < 2) {
    return;
  }
  const evidence = caseHintEvidence(trials);
  if (
    !isStable(trials) &&
    otherParticipantStable(
      view.participants,
      view.groupsByParticipant,
      entry.participant.id,
      caseId,
    )
  ) {
    addHint(
      view.context,
      {
        kind: 'variant_instability',
        message: `Diagnostic hint (heuristic): "${entry.participant.label}" varies across repeats on case "${caseId}" while other variants are stable.`,
        count: evidence.outcomes.length,
        trialIds: trials.slice(0, 10).map((trial) => trial.trial.id),
      },
      [entry.participant.id],
    );
  }
  if (evidence.errorCodes.length > 1) {
    addHint(
      view.context,
      {
        kind: 'env_or_grader_signal',
        message: `Diagnostic hint (heuristic): "${entry.participant.label}" saw differing run errors on case "${caseId}" (${evidence.errorCodes.join(', ')}).`,
        count: evidence.errorTrials.length,
        trialIds: evidence.errorTrials.slice(0, 10).map((trial) => trial.trial.id),
      },
      [entry.participant.id],
    );
  }
}

function buildInstabilityHints(
  participants: readonly EvalAggregateParticipantInput[],
  context: EvalAggregateHintContext,
): void {
  const groupsByParticipant: Map<string, ReadonlyMap<string, EvalAggregateTrialInput[]>> = new Map(
    participants.map((entry) => [entry.participant.id, groupTrialsByCase(entry.trials)]),
  );
  const view: InstabilityView = { participants, groupsByParticipant, context };
  for (const entry of participants) {
    const groups = groupsByParticipant.get(entry.participant.id) ?? new Map();
    for (const caseId of [...groups.keys()].sort()) {
      addCaseHints(entry, caseId, groups.get(caseId) ?? [], view);
    }
  }
}

interface TaskGapKeyState {
  caseId: string;
  criterionKey: string;
  participants: Map<string, EvalAggregateTrialInput[]>;
}

function trialFailsCriterion(trial: EvalAggregateTrialInput, criterionKey: string): boolean {
  const criterion = trial.score.criteria.find((item) => item.criterionKey === criterionKey);
  return criterion?.effective?.passed === false;
}

function collectTaskGapStates(
  participants: readonly EvalAggregateParticipantInput[],
): Map<string, TaskGapKeyState> {
  const states = new Map<string, TaskGapKeyState>();
  for (const entry of participants) {
    for (const trial of entry.trials) {
      for (const criterion of trial.score.criteria) {
        const key = `${trial.trial.caseId}\u0000${criterion.criterionKey}`;
        const state = states.get(key) ?? {
          caseId: trial.trial.caseId,
          criterionKey: criterion.criterionKey,
          participants: new Map(),
        };
        const list = state.participants.get(entry.participant.id) ?? [];
        list.push(trial);
        state.participants.set(entry.participant.id, list);
        states.set(key, state);
      }
    }
  }
  return states;
}

function failedTrialsForState(
  state: TaskGapKeyState,
  participants: readonly EvalAggregateParticipantInput[],
): EvalAggregateTrialInput[] | null {
  if (state.participants.size !== participants.length) {
    return null;
  }
  const failedTrials: EvalAggregateTrialInput[] = [];
  for (const participant of participants) {
    const trials = state.participants.get(participant.participant.id) ?? [];
    if (trials.length === 0) {
      return null;
    }
    if (trials.some((trial) => !trialFailsCriterion(trial, state.criterionKey))) {
      return null;
    }
    failedTrials.push(...trials);
  }
  return failedTrials;
}

function buildTaskGapHints(
  participants: readonly EvalAggregateParticipantInput[],
  context: EvalAggregateHintContext,
): void {
  if (participants.length < 2) {
    return;
  }
  const participantIds = participants.map((participant) => participant.participant.id);
  for (const state of collectTaskGapStates(participants).values()) {
    const failedTrials = failedTrialsForState(state, participants);
    if (failedTrials === null) {
      continue;
    }
    addHint(
      context,
      {
        kind: 'task_gap',
        message: `Diagnostic hint (heuristic): all variants failed criterion "${state.criterionKey}" on case "${state.caseId}" across every repeat.`,
        count: failedTrials.length,
        trialIds: failedTrials.slice(0, 10).map((trial) => trial.trial.id),
      },
      participantIds,
    );
  }
}

export function buildEvalExperimentHints(
  participants: readonly EvalAggregateParticipantInput[],
): EvalAggregateHintContext {
  const context: EvalAggregateHintContext = { hints: [], byParticipant: new Map() };
  buildInstabilityHints(participants, context);
  buildTaskGapHints(participants, context);
  return context;
}
