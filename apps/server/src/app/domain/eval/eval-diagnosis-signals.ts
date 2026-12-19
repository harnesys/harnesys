import type { EvalCriterion, EvalEventFrame, EvalRun, EvalStreamEvent } from '@harnesys/contracts';
import { addTaxonomy, type TaxonomyEvidence } from './eval-diagnosis-taxonomy.ts';
import { canonicalFingerprint, sortedFrames } from './eval-timeline.ts';

export const EVAL_DIAGNOSIS_TOOL_ERROR_THRESHOLD = 3;
export const EVAL_DIAGNOSIS_TOKEN_GROWTH_FACTOR = 4;
export const EVAL_DIAGNOSIS_MIN_CONTEXT_TOKENS = 32_000;
export const EVAL_DIAGNOSIS_MIN_GROWTH_TOKENS = EVAL_DIAGNOSIS_MIN_CONTEXT_TOKENS;

export interface EvalDiagnosisCase {
  criteria: readonly EvalCriterion[];
}

function recordToolFailure(
  frame: EvalEventFrame,
  failureCounts: Map<string, number>,
  list: TaxonomyEvidence[],
): number {
  const event = frame.event;
  if (event.type !== 'tool.completed' || event.ok) {
    return 0;
  }
  const failures = (failureCounts.get(event.name) ?? 0) + 1;
  failureCounts.set(event.name, failures);
  if (failures >= 2) {
    addTaxonomy(list, 'tool_loop', `event:${frame.seq}:repeat_failure:${event.name}`);
  }
  return 1;
}

interface RecordedToolCall {
  name: string;
  input: unknown;
  seq: number;
  step: number;
}

function collectToolCalls(ordered: readonly EvalEventFrame[]): RecordedToolCall[] {
  const calls = new Map<string, RecordedToolCall>();
  let step = 0;
  for (const frame of ordered) {
    const event = frame.event;
    if (event.type === 'usage') {
      step += 1;
      continue;
    }
    if (event.type !== 'tool.started') {
      continue;
    }
    const toolCallId = event.toolCallId.trim();
    if (toolCallId.length === 0) {
      continue;
    }
    const existing = calls.get(toolCallId);
    if (existing === undefined) {
      calls.set(toolCallId, {
        name: event.name,
        input: event.input,
        seq: frame.seq,
        step,
      });
      continue;
    }
    if (event.name.trim().length > 0) {
      existing.name = event.name;
    }
    if (event.input !== undefined) {
      existing.input = event.input;
    }
  }
  return [...calls.values()];
}

function fingerprintOfToolCall(call: RecordedToolCall): string {
  return `${call.name}:${canonicalFingerprint(call.input)}`;
}

function callsByStep(
  ordered: readonly EvalEventFrame[],
): Map<number, Map<string, RecordedToolCall>> {
  const grouped = new Map<number, Map<string, RecordedToolCall>>();
  for (const call of collectToolCalls(ordered)) {
    const fingerprint = fingerprintOfToolCall(call);
    const stepCalls = grouped.get(call.step) ?? new Map<string, RecordedToolCall>();
    if (!stepCalls.has(fingerprint)) {
      stepCalls.set(fingerprint, call);
    }
    grouped.set(call.step, stepCalls);
  }
  return grouped;
}

function recordRepeatedTools(
  grouped: ReadonlyMap<number, ReadonlyMap<string, RecordedToolCall>>,
  list: TaxonomyEvidence[],
): void {
  const repeatState = new Map<string, { lastStep: number; consecutive: number }>();
  for (const step of [...grouped.keys()].sort((left, right) => left - right)) {
    const stepCalls = grouped.get(step);
    if (stepCalls === undefined) {
      continue;
    }
    for (const [fingerprint, call] of stepCalls) {
      const previous = repeatState.get(fingerprint);
      const consecutive =
        previous !== undefined && previous.lastStep === step - 1 ? previous.consecutive + 1 : 1;
      repeatState.set(fingerprint, { lastStep: step, consecutive });
      if (consecutive >= 3) {
        addTaxonomy(list, 'tool_loop', `event:${call.seq}:repeat_tool:${call.name}`);
      }
    }
  }
}

function countFailedTools(ordered: readonly EvalEventFrame[], list: TaxonomyEvidence[]): number {
  const failureCounts = new Map<string, number>();
  let failedTools = 0;
  for (const frame of ordered) {
    failedTools += recordToolFailure(frame, failureCounts, list);
  }
  return failedTools;
}

function addToolLoopEvidence(ordered: readonly EvalEventFrame[], list: TaxonomyEvidence[]): number {
  const failedTools = countFailedTools(ordered, list);
  recordRepeatedTools(callsByStep(ordered), list);
  return failedTools;
}

export function diagnoseToolLoopAndErrors(
  run: EvalRun | null,
  events: readonly EvalEventFrame[],
  list: TaxonomyEvidence[],
): void {
  const failedTools = addToolLoopEvidence(sortedFrames(events), list);
  const toolErrors = Math.max(run?.stats.toolErrors ?? 0, failedTools);
  if (toolErrors >= EVAL_DIAGNOSIS_TOOL_ERROR_THRESHOLD) {
    addTaxonomy(list, 'tool_errors', `run:${run?.id ?? 'none'}:tool_errors:${toolErrors}`);
  }
}

function addInputLimitEvidence(
  run: EvalRun | null,
  caseDefinition: EvalDiagnosisCase | null,
  list: TaxonomyEvidence[],
): void {
  const inputTokens = run?.stats.inputTokens ?? null;
  if (inputTokens === null) {
    return;
  }
  for (const criterion of caseDefinition?.criteria ?? []) {
    if (criterion.kind !== 'limits' || criterion.maxInputTokens === undefined) {
      continue;
    }
    if (inputTokens >= criterion.maxInputTokens) {
      addTaxonomy(
        list,
        'context_blowup',
        `criterion:${criterion.id}:maxInputTokens:${criterion.maxInputTokens}`,
      );
    }
  }
}

function contextTokensOf(event: Extract<EvalStreamEvent, { type: 'usage' }>): number | null {
  // inputTokens is the inclusive prompt total (including cache reads/writes); cache fields are
  // breakdown metadata and must not be added again.
  return event.inputTokens;
}

function scanContextSignals(events: readonly EvalEventFrame[]): {
  compactions: number;
  contextTokens: number[];
} {
  let compactions = 0;
  const contextTokens: number[] = [];
  for (const frame of events) {
    const event = frame.event;
    if (event.type === 'run.notice' && event.code.toLowerCase().includes('compact')) {
      compactions += 1;
    }
    if (event.type === 'usage') {
      const tokens = contextTokensOf(event);
      if (tokens !== null) {
        contextTokens.push(tokens);
      }
    }
  }
  return { compactions, contextTokens };
}

function addTokenGrowthEvidence(contextTokens: readonly number[], list: TaxonomyEvidence[]): void {
  if (contextTokens.length < 2) {
    return;
  }
  const positives = contextTokens.filter((value) => value > 0);
  if (positives.length === 0) {
    return;
  }
  const minTokens = Math.min(...positives);
  const maxTokens = Math.max(...positives);
  const grew =
    maxTokens >= minTokens * EVAL_DIAGNOSIS_TOKEN_GROWTH_FACTOR &&
    maxTokens >= EVAL_DIAGNOSIS_MIN_CONTEXT_TOKENS;
  if (grew) {
    addTaxonomy(list, 'context_blowup', `events:input_token_growth:${minTokens}->${maxTokens}`);
  }
}

export function diagnoseContextBlowup(
  run: EvalRun | null,
  caseDefinition: EvalDiagnosisCase | null,
  events: readonly EvalEventFrame[],
  list: TaxonomyEvidence[],
): void {
  addInputLimitEvidence(run, caseDefinition, list);
  const signals = scanContextSignals(events);
  if (signals.compactions >= 2) {
    addTaxonomy(list, 'context_blowup', `events:compaction_notices:${signals.compactions}`);
  }
  addTokenGrowthEvidence(signals.contextTokens, list);
}
