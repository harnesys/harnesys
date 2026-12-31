import type {
  WorkflowArtifact,
  WorkflowEvent,
  WorkflowHumanTask,
  WorkflowNode,
  WorkflowRun,
  WorkflowStep,
} from '@harnesys/contracts';
import { ArrowDownRightIcon, ArrowLeftIcon, LockIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import {
  formatWorkflowDuration,
  WorkflowKeyValue,
  WorkflowKeyValueList,
  type WorkflowNodeOverlay,
  WorkflowPanelSection,
  WorkflowRunStatusBadge,
  WorkflowStatusOverlay,
  WorkflowStepStatusBadge,
  workflowNodeLabel,
} from '@/features/workflows/common';
import { workflowRunOriginLabel } from '@/features/workflows/library/model/workflow-library';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Button } from '@/shared/ui/button';
import { ErrorNotice } from '@/shared/ui/error-notice';
import {
  formatCacheTokens,
  formatRunDuration,
  formatRunDurationBetween,
  formatTokenCount,
  formatUsageCostLine,
  formatWorkflowUsd,
  sumAttemptUsage,
  summarizeRunSteps,
} from '../model/run-format';
import { humanTasksForStep, pendingHumanTasks } from '../model/run-human';
import type { RunForeachItem } from '../model/run-items';
import { runNodeAppearance } from '../model/run-node-appearance';
import type { RunNodeMatch } from '../model/run-overlays';
import { WorkflowAgentExecutionSection } from './agent-execution-section';
import { WorkflowLlmExecutionSection } from './llm-execution-section';
import { RunAttemptList } from './run-attempt-list';
import { EventsSection } from './run-inspector-events';
import { ArtifactsSection, DefinitionSection, ItemInspector } from './run-inspector-sections';
import { RunJsonBlock } from './run-json-block';
import { RunStepActions } from './run-step-actions';
import type { UseRunActionsResult } from './use-run-actions';
import { WorkflowDecisionResultSection } from './workflow-decision-result-section';
import { WorkflowHumanForm } from './workflow-human-form';

export interface RunInspectorProps {
  orgId: string;
  run: WorkflowRun | null;
  node: WorkflowNode | null;
  overlay?: WorkflowNodeOverlay;
  match?: RunNodeMatch;
  steps: readonly WorkflowStep[];
  selectedItem: RunForeachItem | null;
  artifacts: readonly WorkflowArtifact[];
  humanTasks: readonly WorkflowHumanTask[];
  events: readonly WorkflowEvent[];
  actions: UseRunActionsResult;
  onDrill: ((nodeId: string) => void) | null;
  onSelectNode: (nodeId: string) => void;
  onClose: (() => void) | null;
  onClearItem?: (() => void) | null;
  now: number;
}

function pickRepresentativeStep(steps: readonly WorkflowStep[]): WorkflowStep | null {
  if (steps.length === 0) {
    return null;
  }
  const priority = ['running', 'failed', 'indeterminate', 'waiting', 'waiting_capacity', 'queued'];
  for (const status of priority) {
    const match = steps.find((step) => step.status === status);
    if (match !== undefined) {
      return match;
    }
  }
  return steps[0] ?? null;
}

function formatOverviewTime(value: string | null | undefined, timeZone: string): string {
  return value === null || value === undefined || value.length === 0
    ? '—'
    : formatDateTime(value, timeZone);
}

function RunOverview({
  run,
  steps,
  humanTasks,
  timeZone,
  now,
}: {
  run: WorkflowRun | null;
  steps: readonly WorkflowStep[];
  humanTasks: readonly WorkflowHumanTask[];
  timeZone: string;
  now: number;
}) {
  const summary = summarizeRunSteps(steps);
  const pendingTasks = pendingHumanTasks(humanTasks).length;
  const error = run?.error ?? null;
  let stepsValue = '—';
  if (run !== null) {
    const parts = [`${summary.total} total`, `${summary.done} done`];
    if (summary.running > 0) {
      parts.push(`${summary.running} running`);
    }
    if (summary.failed > 0) {
      parts.push(`${summary.failed} failed`);
    }
    stepsValue = parts.join(' · ');
  }
  return (
    <aside
      className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background"
      aria-label="Run overview"
      data-testid="run-inspector"
    >
      <div className="flex shrink-0 flex-col gap-1 border-border border-b p-4">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-medium text-sm">Run overview</span>
          {run === null ? null : <WorkflowRunStatusBadge status={run.status} />}
        </div>
        {run === null ? null : (
          <span className="truncate font-mono text-[11px] text-muted-foreground">{run.id}</span>
        )}
      </div>
      <section
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        aria-label="Run details"
        data-testid="run-overview-scroll"
      >
        {run === null ? null : (
          <WorkflowPanelSection title="Summary">
            <WorkflowKeyValueList>
              <WorkflowKeyValue label="Version">
                {run.versionNumber === undefined ? '—' : `v${run.versionNumber}`}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Origin">
                {workflowRunOriginLabel(run.origin)}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Created">
                {formatOverviewTime(run.createdAt, timeZone)}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Duration">
                {formatRunDurationBetween(run.startedAt, run.settledAt, now)}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Steps" mono>
                {stepsValue}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Usage">{formatUsageCostLine(run)}</WorkflowKeyValue>
              <WorkflowKeyValue label="Waiting input">
                {pendingTasks === 0 ? 'None' : `${pendingTasks} pending`}
              </WorkflowKeyValue>
            </WorkflowKeyValueList>
          </WorkflowPanelSection>
        )}
        {error === null ? null : (
          <WorkflowPanelSection title="Error">
            <ErrorNotice title={error.code} message={error.message} />
          </WorkflowPanelSection>
        )}
        <div className="px-4 py-3" data-testid="run-inspector-empty">
          <p className="text-muted-foreground text-xs">
            Select a node on the graph or an item in the list to inspect its prompt, input, attempts
            and results.
          </p>
        </div>
      </section>
    </aside>
  );
}

function OverviewSection({
  match,
  matchedSteps,
  representative,
  overlay,
  now,
  timeZone,
}: {
  match: RunNodeMatch | undefined;
  matchedSteps: readonly WorkflowStep[];
  representative: WorkflowStep | null;
  overlay: WorkflowNodeOverlay | undefined;
  now: number;
  timeZone: string;
}) {
  return (
    <div data-testid="run-inspector-overview">
      <WorkflowPanelSection title="Overview">
        <WorkflowKeyValueList>
          <WorkflowKeyValue label="Path" mono>
            {matchedSteps.length === 0
              ? (match?.instances[0]?.pathKey ?? '—')
              : matchedSteps.map((step) => step.pathKey).join(', ')}
          </WorkflowKeyValue>
          <WorkflowKeyValue label="Attempt">
            {representative === null ? '—' : String(representative.currentAttempt)}
          </WorkflowKeyValue>
          <WorkflowKeyValue label="Started">
            {formatOverviewTime(representative?.startedAt, timeZone)}
          </WorkflowKeyValue>
          <WorkflowKeyValue label="Settled">
            {formatOverviewTime(representative?.settledAt, timeZone)}
          </WorkflowKeyValue>
          <WorkflowKeyValue label="Duration">
            {representative === null
              ? formatRunDuration(overlay?.durationMs)
              : formatRunDurationBetween(representative.startedAt, representative.settledAt, now)}
          </WorkflowKeyValue>
          {overlay?.locked === true ? (
            <WorkflowKeyValue label="Locked">
              <span className="inline-flex items-center gap-1 text-xs">
                <LockIcon aria-hidden="true" className="size-3" />
                {overlay.lockedReason ?? 'Locked for amendments'}
              </span>
            </WorkflowKeyValue>
          ) : null}
        </WorkflowKeyValueList>
      </WorkflowPanelSection>
    </div>
  );
}

function ErrorSection({
  step,
  overlay,
}: {
  step: WorkflowStep | null;
  overlay: WorkflowNodeOverlay | undefined;
}) {
  if (step?.error === null || step?.error === undefined) {
    if (overlay?.errorMessage === undefined) {
      return null;
    }
    return (
      <div data-testid="run-inspector-error">
        <WorkflowPanelSection title="Error">
          <ErrorNotice title="Step failed" message={overlay.errorMessage} />
        </WorkflowPanelSection>
      </div>
    );
  }
  return (
    <div data-testid="run-inspector-error">
      <WorkflowPanelSection title="Error">
        <ErrorNotice title={step.error.code} message={step.error.message} testId="run-step-error" />
        {step.error.details === undefined ? null : (
          <RunJsonBlock value={step.error.details} testId="run-step-error-details" />
        )}
      </WorkflowPanelSection>
    </div>
  );
}

export function RunInspector(props: RunInspectorProps) {
  const {
    orgId,
    run,
    node,
    overlay,
    match,
    steps,
    selectedItem,
    artifacts,
    humanTasks,
    events,
    actions,
    onDrill,
    onSelectNode,
    onClose,
    onClearItem,
    now,
  } = props;
  const timeZone = useOrgTimeZone();
  if (node === null) {
    if (selectedItem !== null) {
      return (
        <ItemInspector
          item={selectedItem}
          steps={steps}
          onSelectNode={onSelectNode}
          onClose={onClearItem ?? null}
        />
      );
    }
    return (
      <RunOverview run={run} steps={steps} humanTasks={humanTasks} timeZone={timeZone} now={now} />
    );
  }
  const matchedSteps = match?.steps ?? [];
  const representative = pickRepresentativeStep(matchedSteps);
  const appearance = runNodeAppearance(node.type);
  const Icon = appearance.icon;
  const stepTasks = matchedSteps.flatMap((step) => humanTasksForStep(humanTasks, step));
  const pendingTasks = pendingHumanTasks(stepTasks);
  const stepArtifacts = artifacts.filter((artifact) =>
    matchedSteps.some((step) => artifact.stepId === step.id || artifact.pathKey === step.pathKey),
  );
  const attempts = matchedSteps.flatMap((step) => step.attempts ?? []);
  const attemptUsage = sumAttemptUsage(attempts);
  const agentPathKey = representative?.pathKey ?? match?.instances[0]?.pathKey ?? node.id;
  const agentAttempt = representative?.currentAttempt ?? attempts.at(-1)?.attempt ?? 1;
  const agentActive =
    representative?.status === 'running' ||
    representative?.status === 'waiting' ||
    representative?.status === 'waiting_capacity';
  const aggregated = matchedSteps.length > 1;
  const aggregateNote = aggregated
    ? `Aggregated across ${matchedSteps.length} item instances. Input, Result, Decision and events show ${representative?.pathKey ?? 'no step'}; select an item to inspect or act on one instance.`
    : null;
  return (
    <aside
      className="flex min-h-0 w-full flex-1 flex-col overflow-hidden bg-background"
      aria-label="Step inspector"
      data-testid="run-inspector"
    >
      <div
        className="flex shrink-0 flex-col gap-2 border-border border-b p-4"
        data-testid="run-inspector-header"
      >
        <div className="flex min-w-0 items-start gap-2">
          {onClose === null ? null : (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="mt-0.5 -ml-1 shrink-0"
              aria-label="Close inspector"
              title="Back to run overview"
              data-testid="run-inspector-close"
              onClick={onClose}
            >
              <ArrowLeftIcon />
            </Button>
          )}
          <span
            className={`flex size-7 shrink-0 items-center justify-center rounded-md ${appearance.iconWrap}`}
          >
            <Icon aria-hidden="true" className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="break-words font-medium text-sm leading-5">{workflowNodeLabel(node)}</p>
            <p className="break-all font-mono text-[11px] text-muted-foreground">
              {node.type}:{node.id}
            </p>
          </div>
        </div>
        {overlay === undefined ? null : (
          <div className="flex flex-wrap items-center gap-1.5" data-testid="run-inspector-badges">
            {overlay.attempt !== undefined && overlay.attempt > 0 ? (
              <span className="rounded bg-muted px-1 py-0.5 font-mono text-[10px] text-muted-foreground">
                attempt {overlay.attempt}
              </span>
            ) : null}
            {overlay.durationMs !== undefined && overlay.durationMs !== null ? (
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                {formatWorkflowDuration(overlay.durationMs)}
              </span>
            ) : null}
            {overlay.locked === true ? (
              <span className="inline-flex items-center gap-1 rounded bg-muted px-1 py-0.5 text-[10px] text-muted-foreground">
                <LockIcon aria-hidden="true" className="size-2.5" />
                locked
              </span>
            ) : null}
            {overlay.status === undefined ? null : (
              <WorkflowStepStatusBadge status={overlay.status} />
            )}
          </div>
        )}
        {overlay === undefined ? null : (
          <WorkflowStatusOverlay overlay={overlay} showStatus={false} showMetadata={false} />
        )}
        {aggregateNote === null ? null : (
          <p className="rounded bg-muted px-2 py-1 text-[11px] text-muted-foreground">
            {aggregateNote}
          </p>
        )}
        {onDrill === null && aggregated ? null : (
          <div className="flex flex-wrap items-center gap-1.5">
            {onDrill === null ? null : (
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-testid="run-step-drill"
                onClick={() => onDrill(node.id)}
              >
                <ArrowDownRightIcon aria-hidden="true" className="size-3" />
                Open container
              </Button>
            )}
            {aggregated ? null : (
              <RunStepActions step={representative} node={node} actions={actions} />
            )}
          </div>
        )}
      </div>
      <section
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
        aria-label="Step details"
        data-testid="run-inspector-scroll"
      >
        <OverviewSection
          match={match}
          matchedSteps={matchedSteps}
          representative={representative}
          overlay={overlay}
          now={now}
          timeZone={timeZone}
        />
        <DefinitionSection node={node} />
        {node.type === 'decision' ? (
          <WorkflowDecisionResultSection node={node} output={representative?.output} />
        ) : null}
        {node.type === 'agent' ? (
          <WorkflowAgentExecutionSection
            orgId={orgId}
            runId={run?.id ?? ''}
            node={node}
            pathKey={agentPathKey}
            attempt={agentAttempt}
            active={agentActive}
          />
        ) : null}
        {node.type === 'llm' ? (
          <WorkflowLlmExecutionSection
            orgId={orgId}
            runId={run?.id ?? ''}
            node={node}
            pathKey={agentPathKey}
            attempt={agentAttempt}
            active={agentActive}
          />
        ) : null}
        <div data-testid="run-inspector-input">
          <WorkflowPanelSection title="Input">
            <RunJsonBlock
              value={representative?.input}
              emptyLabel="No input recorded yet."
              testId="run-step-input"
            />
          </WorkflowPanelSection>
        </div>
        <div data-testid="run-inspector-result">
          <WorkflowPanelSection title="Result">
            <RunJsonBlock
              value={representative?.output ?? undefined}
              emptyLabel="No result yet."
              testId="run-step-output"
            />
          </WorkflowPanelSection>
        </div>
        <ErrorSection step={representative} overlay={overlay} />
        {stepTasks.length === 0 ? null : (
          <div data-testid="run-inspector-human">
            <WorkflowPanelSection title="Human input" count={pendingTasks.length}>
              <div className="flex flex-col gap-2">
                {stepTasks.map((task) => (
                  <WorkflowHumanForm
                    key={task.id}
                    orgId={task.orgId}
                    task={task}
                    testId={
                      task.status === 'pending' ? 'workflow-human-form' : `run-human-${task.id}`
                    }
                  />
                ))}
              </div>
            </WorkflowPanelSection>
          </div>
        )}
        <ArtifactsSection orgId={orgId} artifacts={stepArtifacts} />
        <div data-testid="run-inspector-cost">
          <WorkflowPanelSection title="Cost & usage">
            <WorkflowKeyValueList>
              <WorkflowKeyValue label="Run usage">{formatUsageCostLine(run)}</WorkflowKeyValue>
              <WorkflowKeyValue label="Step attempts" mono>
                {attempts.length === 0
                  ? 'No attempts yet'
                  : `${attempts.length} · ${formatWorkflowUsd(attemptUsage.costUsd)} · ${formatTokenCount(attemptUsage.tokens)} tokens`}
              </WorkflowKeyValue>
              <WorkflowKeyValue label="Cache" mono>
                {formatCacheTokens(attemptUsage.cacheReadTokens, attemptUsage.cacheWriteTokens)}
              </WorkflowKeyValue>
            </WorkflowKeyValueList>
          </WorkflowPanelSection>
        </div>
        <div data-testid="run-inspector-attempts">
          <WorkflowPanelSection title="Attempts" count={attempts.length}>
            <RunAttemptList attempts={attempts} now={now} />
          </WorkflowPanelSection>
        </div>
        <EventsSection events={events} step={representative} nodeId={node.id} />
      </section>
    </aside>
  );
}
