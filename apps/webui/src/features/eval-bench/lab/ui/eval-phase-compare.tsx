import type {
  EvalEventFrame,
  EvalPhaseStat,
  EvalTrialReport,
  EvalTrialTimeline,
} from '@harnesys/contracts';
import { useQueries } from '@tanstack/react-query';
import { evalTrialTraceQuery } from '@/shared/api/eval-lab-report';
import { Badge } from '@/shared/ui/badge';
import { formatWallTime } from '../../model/eval-format';
import {
  EVAL_PHASES,
  firstDivergenceIndex,
  maxTimelineSteps,
  phaseLabel,
  phaseStatOf,
} from '../model/eval-phase-model';
import { outcomeClass, outcomeLabel, trialOutcome } from '../model/eval-view-model';

const MAX_PHASE_TRIALS = 12;

interface PhaseRow {
  trial: EvalTrialReport;
  events: readonly EvalEventFrame[];
  timeline: EvalTrialTimeline | null;
}

function PhaseCell({ stats, maxSteps }: { stats: EvalPhaseStat | null; maxSteps: number }) {
  if (!stats || stats.events === 0) {
    return <span className="text-muted-foreground">—</span>;
  }
  const width = maxSteps > 0 ? Math.max(4, Math.round((stats.steps / maxSteps) * 100)) : 0;
  return (
    <div className="flex min-w-24 flex-col gap-1">
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-primary/70" style={{ width: `${width}%` }} />
      </div>
      <div className="text-[11px] leading-tight">
        <span className="font-medium">{stats.steps} steps</span>
        <span className="text-muted-foreground">
          {' '}
          · {stats.toolCalls} tools · {stats.toolErrors} err
        </span>
      </div>
      {stats.wallTimeMs > 0 ? (
        <div className="text-[10px] text-muted-foreground">~{formatWallTime(stats.wallTimeMs)}</div>
      ) : null}
    </div>
  );
}

function DivergenceCell({
  baseline,
  events,
}: {
  baseline: readonly EvalEventFrame[] | null;
  events: readonly EvalEventFrame[];
}) {
  if (events.length === 0) {
    return <span>no events loaded</span>;
  }
  if (baseline === null) {
    return <span>baseline</span>;
  }
  const divergence = firstDivergenceIndex(baseline, events);
  return <span>{divergence === null ? 'same as baseline' : `event #${divergence}`}</span>;
}

export function EvalPhaseCompare({
  orgId,
  benchId,
  trials,
  participantLabels,
}: {
  orgId: string;
  benchId: string;
  trials: readonly EvalTrialReport[];
  participantLabels: ReadonlyMap<string, string>;
}) {
  const shown = trials.slice(0, MAX_PHASE_TRIALS);
  const queries = useQueries({
    queries: shown.map((trial) =>
      evalTrialTraceQuery(orgId, benchId, trial.trial.id, { limit: 100 }),
    ),
  });
  const rows: PhaseRow[] = shown.map((trial, index) => ({
    trial,
    events: queries[index]?.data?.events ?? [],
    timeline: queries[index]?.data?.diagnosis.timeline ?? null,
  }));
  const maxSteps = maxTimelineSteps(rows.map((row) => row.timeline));
  const baseline = rows.find((row) => row.events.length > 0)?.events ?? null;
  const anyLoading = queries.some((query) => query.isPending);
  const anyError = queries.find((query) => query.isError)?.error ?? null;

  if (shown.length === 0) {
    return <p className="text-muted-foreground text-xs">No trials for this case yet.</p>;
  }
  return (
    <div className="flex flex-col gap-2" data-testid="eval-phase-compare">
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="font-medium">Phase compare</span>
        <span className="text-muted-foreground">
          Heuristic phases reported by the server trace diagnosis; first divergence compares the
          loaded trace pages (100 events per trial).
        </span>
        {anyLoading ? <Badge variant="outline">Loading traces…</Badge> : null}
      </div>
      {anyError ? (
        <p className="text-destructive text-xs" role="alert">
          Could not load one or more traces: {anyError.message}
        </p>
      ) : null}
      <div className="overflow-auto rounded-xl border bg-card/40">
        <table className="w-full min-w-max border-collapse text-xs">
          <thead>
            <tr className="border-b bg-muted/30">
              <th className="sticky left-0 z-10 min-w-40 border-r bg-muted/30 px-2.5 py-2 text-left font-medium">
                Trial
              </th>
              {EVAL_PHASES.map((phase) => (
                <th
                  key={phase}
                  className="border-r px-2.5 py-2 text-left font-medium last:border-r-0"
                >
                  {phaseLabel(phase)}
                </th>
              ))}
              <th className="px-2.5 py-2 text-left font-medium">First divergence</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const outcome = trialOutcome(row.trial);
              const pending = queries[index]?.isPending ?? false;
              return (
                <tr key={row.trial.trial.id} className="border-b last:border-b-0">
                  <th className="sticky left-0 z-10 min-w-40 border-r bg-card px-2.5 py-2 text-left align-top font-medium">
                    <div className="truncate">
                      {participantLabels.get(row.trial.trial.participantId) ?? 'Participant'}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1 font-normal">
                      <span className="text-muted-foreground">
                        repeat {row.trial.trial.repeatIndex}
                      </span>
                      <Badge variant="outline" className={outcomeClass(outcome)}>
                        {outcomeLabel(outcome)}
                      </Badge>
                    </div>
                    <div className="mt-0.5 font-normal text-[10px] text-muted-foreground">
                      {row.timeline ? `${row.timeline.totalEvents} events` : 'no timeline'}
                    </div>
                  </th>
                  {EVAL_PHASES.map((phase) => (
                    <td key={phase} className="border-r px-2.5 py-2 align-top last:border-r-0">
                      {pending ? (
                        <span className="text-muted-foreground">…</span>
                      ) : (
                        <PhaseCell stats={phaseStatOf(row.timeline, phase)} maxSteps={maxSteps} />
                      )}
                    </td>
                  ))}
                  <td className="px-2.5 py-2 align-top text-muted-foreground">
                    {pending ? (
                      <span>…</span>
                    ) : (
                      <DivergenceCell baseline={baseline} events={row.events} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {trials.length > MAX_PHASE_TRIALS ? (
        <p className="text-[11px] text-muted-foreground">
          Showing the first {MAX_PHASE_TRIALS} of {trials.length} trials for this case.
        </p>
      ) : null}
    </div>
  );
}
