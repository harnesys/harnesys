import type {
  DecisionBox,
  DecisionModelRef,
  DecisionNode,
  DecisionQuestion,
  WorkflowDecisionAnswer,
  WorkflowDecisionOutput,
  WorkflowDecisionUsage,
} from '@harnesys/contracts';
import { WorkflowDecisionOutputSchema } from '@harnesys/contracts';
import { formatTokenCount, formatWorkflowUsd } from './run-format';

export type DecisionQuestionKind = 'boolean' | 'choice' | 'score' | 'box';

export type DecisionOutputParse =
  | { state: 'empty' }
  | { state: 'invalid'; raw: unknown }
  | { state: 'ok'; output: WorkflowDecisionOutput };

export function parseDecisionOutput(output: unknown): DecisionOutputParse {
  if (output === null || output === undefined) {
    return { state: 'empty' };
  }
  const parsed = WorkflowDecisionOutputSchema.safeParse(output);
  if (!parsed.success) {
    return { state: 'invalid', raw: output };
  }
  return { state: 'ok', output: parsed.data };
}

export interface DecisionProbabilityRow {
  key: string;
  label: string;
  probability: number;
  percent: number;
  percentLabel: string;
}

export interface DecisionBoxPart {
  key: keyof DecisionBox;
  value: number;
  percent: number;
  percentLabel: string;
}

interface DecisionAnswerBase {
  qid: string;
  question: DecisionQuestion | null;
  questionType: DecisionQuestionKind;
  confidence: number | null;
  confidenceLabel: string | null;
}

export type DecisionAnswerView =
  | (DecisionAnswerBase & {
      kind: 'boolean';
      probability: number;
      percent: number;
      percentLabel: string;
    })
  | (DecisionAnswerBase & {
      kind: 'choice';
      choiceKey: string;
      choiceLabel: string;
      selectedProbability: number | null;
      selectedProbabilityLabel: string | null;
      probabilities: DecisionProbabilityRow[];
    })
  | (DecisionAnswerBase & {
      kind: 'score';
      score: number;
      scoreLabel: string;
      probabilities: DecisionProbabilityRow[];
    })
  | (DecisionAnswerBase & {
      kind: 'box';
      box: DecisionBox;
      parts: DecisionBoxPart[];
    })
  | (DecisionAnswerBase & { kind: 'missing' });

/** Rounds a 0..1 probability to a whole 0..100 percent. */
export function decisionPercent(probability: number): number {
  if (!Number.isFinite(probability)) {
    return 0;
  }
  return Math.round(Math.min(1, Math.max(0, probability)) * 100);
}

export function formatDecisionProbability(probability: number): string {
  return `${decisionPercent(probability)}%`;
}
export function formatDecisionScore(score: number): string {
  if (!Number.isFinite(score)) {
    return '—';
  }
  return String(Math.round(score * 100) / 100);
}

export function formatDecisionModelRef(model: DecisionModelRef): string {
  return `${model.provider}/${model.model}`;
}
export function decisionModelLabel(
  node: DecisionNode | null,
  output?: WorkflowDecisionOutput | null,
): string {
  if (output?.model !== undefined) {
    return formatDecisionModelRef(output.model);
  }
  if (node?.model !== undefined) {
    return formatDecisionModelRef(node.model);
  }
  return 'Org decision model';
}

export function decisionUsageTokens(
  usage: WorkflowDecisionUsage | null | undefined,
): number | null {
  if (usage === null || usage === undefined) {
    return null;
  }
  if (usage.totalTokens !== undefined) {
    return usage.totalTokens;
  }
  if (usage.inputTokens === undefined && usage.outputTokens === undefined) {
    return null;
  }
  return (usage.inputTokens ?? 0) + (usage.outputTokens ?? 0);
}

export function formatDecisionUsage(
  usage: WorkflowDecisionUsage | null | undefined,
): string | null {
  if (usage === null || usage === undefined) {
    return null;
  }
  const parts: string[] = [];
  const tokens = decisionUsageTokens(usage);
  if (tokens !== null) {
    parts.push(`${formatTokenCount(tokens)} tokens`);
  }
  if (usage.cost !== undefined) {
    parts.push(formatWorkflowUsd(usage.cost));
  }
  return parts.length === 0 ? null : parts.join(' · ');
}

function legendLabel(legend: Record<string, string> | undefined, key: string): string {
  return legend?.[key] ?? key;
}
function compareDescending(left: DecisionProbabilityRow, right: DecisionProbabilityRow): number {
  return right.probability - left.probability || left.key.localeCompare(right.key);
}

function compareScoreKeys(left: DecisionProbabilityRow, right: DecisionProbabilityRow): number {
  const leftNumber = Number(left.key);
  const rightNumber = Number(right.key);
  const leftNumeric = left.key.trim().length > 0 && Number.isFinite(leftNumber);
  const rightNumeric = right.key.trim().length > 0 && Number.isFinite(rightNumber);
  if (leftNumeric && rightNumeric && leftNumber !== rightNumber) {
    return leftNumber - rightNumber;
  }
  if (leftNumeric !== rightNumeric) {
    return leftNumeric ? -1 : 1;
  }
  return left.key.localeCompare(right.key);
}

export function buildDecisionProbabilityRows(
  probabilities: Record<string, number>,
  legend: Record<string, string> | undefined,
  order: 'desc' | 'score',
): DecisionProbabilityRow[] {
  const rows = Object.entries(probabilities).map(([key, probability]) => ({
    key,
    label: legendLabel(legend, key),
    probability,
    percent: decisionPercent(probability),
    percentLabel: formatDecisionProbability(probability),
  }));
  rows.sort(order === 'desc' ? compareDescending : compareScoreKeys);
  return rows;
}
export function buildDecisionBoxParts(box: DecisionBox): DecisionBoxPart[] {
  const keys: readonly (keyof DecisionBox)[] = ['top', 'bottom', 'left', 'right'];
  return keys.map((key) => {
    const value = box[key];
    return {
      key,
      value,
      percent: decisionPercent(value),
      percentLabel: `${decisionPercent(value)}%`,
    };
  });
}

export function decisionQuestionIds(node: DecisionNode, output: WorkflowDecisionOutput): string[] {
  const ids = Object.keys(node.questions);
  const known = new Set(ids);
  const extras = Object.keys(output.answers)
    .filter((qid) => !known.has(qid))
    .sort();
  return [...ids, ...extras];
}

function questionKindOf(
  question: DecisionQuestion | null,
  answer: WorkflowDecisionAnswer | undefined,
): DecisionQuestionKind {
  if (question !== null) {
    return question.type;
  }
  if (answer !== undefined) {
    return answer.type;
  }
  return 'boolean';
}

function answerBase(
  qid: string,
  question: DecisionQuestion | null,
  answer: WorkflowDecisionAnswer | undefined,
  output: WorkflowDecisionOutput,
): DecisionAnswerBase {
  const confidence = output.confidence[qid];
  const hasConfidence = confidence !== undefined;
  return {
    qid,
    question,
    questionType: questionKindOf(question, answer),
    confidence: hasConfidence ? confidence : null,
    confidenceLabel: hasConfidence ? formatDecisionProbability(confidence) : null,
  };
}

function choiceView(
  base: DecisionAnswerBase,
  answer: Extract<WorkflowDecisionAnswer, { type: 'choice' }>,
  legend: Record<string, string> | undefined,
): DecisionAnswerView {
  const probabilities =
    answer.probabilities === undefined
      ? []
      : buildDecisionProbabilityRows(answer.probabilities, legend, 'desc');
  const selectedProbability = answer.probabilities?.[answer.choice];
  const hasSelectedProbability = selectedProbability !== undefined;
  return {
    ...base,
    kind: 'choice',
    choiceKey: answer.choice,
    choiceLabel: legendLabel(legend, answer.choice),
    selectedProbability: hasSelectedProbability ? selectedProbability : null,
    selectedProbabilityLabel: hasSelectedProbability
      ? formatDecisionProbability(selectedProbability)
      : null,
    probabilities,
  };
}

function answerView(
  qid: string,
  node: DecisionNode,
  output: WorkflowDecisionOutput,
): DecisionAnswerView {
  const question = node.questions[qid] ?? null;
  const answer = output.answers[qid];
  const base = answerBase(qid, question, answer, output);
  if (answer === undefined) {
    return { ...base, kind: 'missing' } satisfies DecisionAnswerView;
  }
  const legend = output.legend[qid];
  switch (answer.type) {
    case 'boolean':
      return {
        ...base,
        kind: 'boolean',
        probability: answer.probability,
        percent: decisionPercent(answer.probability),
        percentLabel: formatDecisionProbability(answer.probability),
      };
    case 'choice':
      return choiceView(base, answer, legend);
    case 'score':
      return {
        ...base,
        kind: 'score',
        score: answer.score,
        scoreLabel: formatDecisionScore(answer.score),
        probabilities:
          answer.probabilities === undefined
            ? []
            : buildDecisionProbabilityRows(answer.probabilities, legend, 'score'),
      };
    case 'box':
      return {
        ...base,
        kind: 'box',
        box: answer.box,
        parts: buildDecisionBoxParts(answer.box),
      };
  }
}

export function buildDecisionAnswerViews(
  node: DecisionNode,
  output: WorkflowDecisionOutput,
): DecisionAnswerView[] {
  return decisionQuestionIds(node, output).map((qid) => answerView(qid, node, output));
}
export function formatDecisionAnswerSummary(view: DecisionAnswerView): string {
  switch (view.kind) {
    case 'boolean':
      return `${view.qid}: ${view.percentLabel}`;
    case 'choice': {
      const percent = view.confidenceLabel ?? view.selectedProbabilityLabel ?? null;
      return percent === null
        ? `${view.qid}: ${view.choiceKey}`
        : `${view.qid}: ${view.choiceKey} (${percent})`;
    }
    case 'score':
      return `${view.qid}: ${view.scoreLabel}`;
    case 'box':
      return `${view.qid}: box`;
    case 'missing':
      return `${view.qid}: —`;
  }
}

export interface DecisionTimelineSummary {
  modelLabel: string;
  usageLine: string | null;
  answerLines: string[];
  warnings: string[];
  warningCount: number;
}

export function buildDecisionTimelineSummary(
  node: DecisionNode,
  output: WorkflowDecisionOutput,
): DecisionTimelineSummary {
  const views = buildDecisionAnswerViews(node, output);
  return {
    modelLabel: decisionModelLabel(node, output),
    usageLine: formatDecisionUsage(output.usage),
    answerLines: views.map(formatDecisionAnswerSummary),
    warnings: output.warnings,
    warningCount: output.warnings.length,
  };
}
