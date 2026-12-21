import type { DecisionNode, WorkflowDecisionOutput } from '@harnesys/contracts';
import { TriangleAlertIcon } from 'lucide-react';
import {
  WorkflowKeyValue,
  WorkflowKeyValueList,
  WorkflowPanelSection,
} from '@/features/workflows/common';
import { Progress } from '@/shared/ui/progress';
import {
  buildDecisionAnswerViews,
  type DecisionAnswerView,
  type DecisionProbabilityRow,
  decisionModelLabel,
  formatDecisionUsage,
  parseDecisionOutput,
} from '../model/run-decision';
import { RunJsonBlock } from './run-json-block';

export interface WorkflowDecisionResultSectionProps {
  node: DecisionNode;
  output: unknown;
}

function DecisionProbabilityRows({
  qid,
  rows,
}: {
  qid: string;
  rows: readonly DecisionProbabilityRow[];
}) {
  if (rows.length === 0) {
    return null;
  }
  return (
    <ul
      className="flex min-w-0 list-none flex-col gap-1 p-0"
      data-testid={`run-decision-probabilities-${qid}`}
    >
      {rows.map((row) => (
        <li key={row.key} className="flex min-w-0 flex-col gap-0.5" data-key={row.key}>
          <div className="flex min-w-0 items-baseline justify-between gap-2 text-[11px]">
            <span className="min-w-0 break-words">{row.label}</span>
            <span className="shrink-0 font-mono text-muted-foreground tabular-nums">
              {row.percentLabel}
            </span>
          </div>
          <Progress
            value={row.percent}
            aria-label={`${row.label} ${row.percentLabel}`}
            className="w-full"
          />
        </li>
      ))}
    </ul>
  );
}

function ConfidenceMeta({ view }: { view: DecisionAnswerView }) {
  const confidenceLabel = view.confidenceLabel;
  const selectedProbabilityLabel = view.kind === 'choice' ? view.selectedProbabilityLabel : null;
  if (confidenceLabel === null && selectedProbabilityLabel === null) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
      {confidenceLabel === null ? null : (
        <span
          className="rounded bg-muted px-1.5 py-0.5 font-mono"
          data-testid={`run-decision-confidence-${view.qid}`}
        >
          Confidence {confidenceLabel}
        </span>
      )}
      {selectedProbabilityLabel === null ? null : (
        <span className="rounded bg-muted px-1.5 py-0.5 font-mono">
          Probability {selectedProbabilityLabel}
        </span>
      )}
    </div>
  );
}

function DecisionAnswerBody({ view }: { view: DecisionAnswerView }) {
  switch (view.kind) {
    case 'boolean':
      return (
        <div
          className="flex min-w-0 flex-col gap-1"
          data-testid={`run-decision-boolean-${view.qid}`}
        >
          <span className="font-mono text-xs">P(true) = {view.percentLabel}</span>
          <Progress
            value={view.percent}
            aria-label={`P(true) ${view.percentLabel}`}
            className="w-full"
          />
        </div>
      );
    case 'choice':
      return (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-1.5 text-xs">
            <span className="text-[11px] text-muted-foreground">Selected</span>
            <span
              className="break-words font-medium"
              data-testid={`run-decision-choice-${view.qid}`}
            >
              {view.choiceLabel}
            </span>
            {view.choiceLabel === view.choiceKey ? null : (
              <code className="rounded bg-muted px-1 font-mono text-[10px] text-muted-foreground">
                {view.choiceKey}
              </code>
            )}
          </div>
          <DecisionProbabilityRows qid={view.qid} rows={view.probabilities} />
        </div>
      );
    case 'score':
      return (
        <div className="flex min-w-0 flex-col gap-1.5">
          <div
            className="flex min-w-0 items-baseline gap-1.5 text-xs"
            data-testid={`run-decision-score-${view.qid}`}
          >
            <span className="text-[11px] text-muted-foreground">Expected score</span>
            <span className="font-medium font-mono">{view.scoreLabel}</span>
          </div>
          <DecisionProbabilityRows qid={view.qid} rows={view.probabilities} />
        </div>
      );
    case 'box':
      return (
        <div className="flex min-w-0 flex-wrap gap-1" data-testid={`run-decision-box-${view.qid}`}>
          {view.parts.map((part) => (
            <span
              key={part.key}
              className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px]"
              title={`${part.key} ${part.value} (${part.percentLabel})`}
              data-testid={`run-decision-box-${view.qid}-${part.key}`}
            >
              {part.key} {part.percentLabel}
            </span>
          ))}
        </div>
      );
    case 'missing':
      return <p className="text-muted-foreground text-xs">No answer recorded for this question.</p>;
  }
}

function DecisionAnswerCard({ view }: { view: DecisionAnswerView }) {
  return (
    <li
      className="flex min-w-0 flex-col gap-1.5 rounded-md border p-2"
      data-testid={`run-decision-answer-${view.qid}`}
      data-question-type={view.questionType}
      data-answer-type={view.kind}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="truncate font-medium font-mono text-xs">{view.qid}</span>
        <span className="rounded bg-muted px-1 py-0.5 font-mono text-[9px] text-muted-foreground">
          {view.questionType}
        </span>
      </div>
      {view.question === null ? null : (
        <p className="break-words text-[11px] text-muted-foreground leading-4">
          {view.question.instructions}
        </p>
      )}
      <ConfidenceMeta view={view} />
      <DecisionAnswerBody view={view} />
    </li>
  );
}

function DecisionWarnings({ warnings }: { warnings: readonly string[] }) {
  return (
    <div
      className="flex min-w-0 items-start gap-1.5 rounded-md border border-amber-500/30 bg-amber-500/10 px-2 py-1.5 text-amber-700 text-xs dark:text-amber-400"
      data-testid="run-decision-warning"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
      <ul className="flex min-w-0 list-disc flex-col gap-0.5 pl-3">
        {warnings.map((warning, index) => (
          <li key={`${index}:${warning}`} className="break-words">
            {warning}
          </li>
        ))}
      </ul>
    </div>
  );
}

function DecisionOutputBody({
  node,
  output,
}: {
  node: DecisionNode;
  output: WorkflowDecisionOutput;
}) {
  const views = buildDecisionAnswerViews(node, output);
  const usageLine = formatDecisionUsage(output.usage);
  return (
    <div className="flex min-w-0 flex-col gap-2.5">
      <WorkflowKeyValueList>
        <WorkflowKeyValue label="Model" mono>
          <span className="break-all" data-testid="run-decision-model">
            {decisionModelLabel(node, output)}
          </span>
        </WorkflowKeyValue>
        {usageLine === null ? null : (
          <WorkflowKeyValue label="Usage" mono>
            <span data-testid="run-decision-usage">{usageLine}</span>
          </WorkflowKeyValue>
        )}
      </WorkflowKeyValueList>
      {output.warnings.length === 0 ? null : <DecisionWarnings warnings={output.warnings} />}
      <ul className="flex min-w-0 list-none flex-col gap-2 p-0" data-testid="run-decision-answers">
        {views.map((view) => (
          <DecisionAnswerCard key={view.qid} view={view} />
        ))}
      </ul>
    </div>
  );
}

export function WorkflowDecisionResultSection({
  node,
  output,
}: WorkflowDecisionResultSectionProps) {
  const parsed = parseDecisionOutput(output);
  return (
    <div data-testid="run-inspector-decision">
      <WorkflowPanelSection title="Decision">
        {parsed.state === 'empty' ? (
          <p className="text-muted-foreground text-xs" data-testid="run-decision-empty">
            No decision recorded yet.
          </p>
        ) : null}
        {parsed.state === 'invalid' ? (
          <div className="flex min-w-0 flex-col gap-1.5" data-testid="run-decision-invalid">
            <p className="text-muted-foreground text-xs">
              Decision output could not be parsed; showing raw output.
            </p>
            <RunJsonBlock value={parsed.raw} testId="run-decision-raw" />
          </div>
        ) : null}
        {parsed.state === 'ok' ? <DecisionOutputBody node={node} output={parsed.output} /> : null}
      </WorkflowPanelSection>
    </div>
  );
}
