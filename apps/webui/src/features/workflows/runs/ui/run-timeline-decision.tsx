import type { WorkflowStepStatus } from '@harnesys/contracts';
import type { RunTimelineEntry } from '../model/run-timeline';

function isActiveStatus(status: WorkflowStepStatus): boolean {
  return (
    status === 'queued' ||
    status === 'running' ||
    status === 'waiting' ||
    status === 'waiting_capacity'
  );
}

export function TimelineDecisionSummary({ entry }: { entry: RunTimelineEntry }) {
  if (entry.nodeType !== 'decision') {
    return null;
  }
  const summary = entry.decisionSummary;
  const paddingLeft = 36 + Math.min(entry.depth, 4) * 8;
  if (summary === null) {
    if (!isActiveStatus(entry.status)) {
      return null;
    }
    return (
      <div
        className="border-border/40 border-t bg-muted/15 py-1 pr-3 font-mono text-[10px] text-muted-foreground leading-4"
        style={{ paddingLeft }}
        data-testid={`run-timeline-decision-${entry.stepId}`}
      >
        decision pending
      </div>
    );
  }
  const metaLine =
    summary.usageLine === null
      ? summary.modelLabel
      : `${summary.modelLabel} · ${summary.usageLine}`;
  return (
    <div
      className="flex min-w-0 flex-col gap-0.5 border-border/40 border-t bg-muted/15 py-1 pr-3 font-mono text-[10px] leading-4"
      style={{ paddingLeft }}
      data-testid={`run-timeline-decision-${entry.stepId}`}
    >
      <div className="truncate text-muted-foreground" title={metaLine}>
        {metaLine}
      </div>
      {summary.answerLines.map((line) => (
        <div key={line} className="truncate text-muted-foreground" title={line}>
          {line}
        </div>
      ))}
      {summary.warningCount === 0 ? null : (
        <div
          className="truncate text-amber-600 dark:text-amber-400"
          title={summary.warnings.join('\n')}
        >
          {summary.warningCount} {summary.warningCount === 1 ? 'warning' : 'warnings'}
        </div>
      )}
    </div>
  );
}
