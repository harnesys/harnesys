import type {
  EvalBenchStatus,
  EvalExperimentReport,
  EvalParticipantView,
  EvalRunStatus,
  EvalRunView,
  EvalVerdict,
} from '@harnesys/contracts';
import { AwardIcon } from 'lucide-react';
import { type ReactNode, useMemo, useState } from 'react';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  caseTitle,
  outcomeClass,
  outcomeLabel,
  reportHasCriteria,
  trialOutcome,
} from '../lab/model/eval-view-model';
import { runStatusLabel } from '../model/eval-format';

export interface TrialRunGroup {
  key: string;
  caseId: string;
  repeatIndex: number;
  runs: EvalRunView[];
}

function trialKeyOfRun(run: EvalRunView): string {
  return run.trialId ?? `${run.caseId ?? 'default'}:${run.repeatIndex}`;
}

export function groupRunsByTrial(runs: readonly EvalRunView[]): TrialRunGroup[] {
  const groups = new Map<string, TrialRunGroup>();
  for (const run of runs) {
    const key = trialKeyOfRun(run);
    const existing = groups.get(key);
    if (existing) {
      existing.runs.push(run);
    } else {
      groups.set(key, {
        key,
        caseId: run.caseId ?? 'default',
        repeatIndex: run.repeatIndex,
        runs: [run],
      });
    }
  }
  const result = [...groups.values()];
  for (const group of result) {
    group.runs.sort((left, right) => left.attempt - right.attempt);
  }
  return result.sort((left, right) => {
    const caseCompare = left.caseId.localeCompare(right.caseId);
    return caseCompare !== 0 ? caseCompare : left.repeatIndex - right.repeatIndex;
  });
}

function trialLabel(
  group: TrialRunGroup,
  report: EvalExperimentReport | null,
  benchRepeatCount: number,
): string {
  let title = group.caseId;
  if (group.caseId === 'default') {
    title = 'Prompt';
  } else if (report) {
    title = caseTitle(report, group.caseId);
  }
  if (benchRepeatCount > 1 || group.repeatIndex > 1) {
    return `${title} · repeat ${group.repeatIndex}`;
  }
  return title;
}

function trialForRun(report: EvalExperimentReport | null, participantId: string, run: EvalRunView) {
  if (!report) {
    return null;
  }
  if (run.trialId) {
    return report.trials.find((entry) => entry.trial.id === run.trialId) ?? null;
  }
  return (
    report.trials.find(
      (entry) =>
        entry.trial.participantId === participantId &&
        entry.trial.caseId === (run.caseId ?? 'default') &&
        entry.trial.repeatIndex === run.repeatIndex,
    ) ?? null
  );
}

export function selectColumnRun(
  participant: EvalParticipantView,
  trialGroups: readonly TrialRunGroup[],
  selectedTrialKey: string | null,
  selectedRunId: string | null,
) {
  const latestRun = participant.latestRun;
  const activeRun =
    participant.runs.find((run) => run.status === 'running' || run.status === 'pending') ?? null;
  const preferredRun = activeRun ?? latestRun;
  const preferredTrialKey = preferredRun ? trialKeyOfRun(preferredRun) : null;
  const activeTrialKey =
    selectedTrialKey && trialGroups.some((group) => group.key === selectedTrialKey)
      ? selectedTrialKey
      : preferredTrialKey;
  const selectedGroup = trialGroups.find((group) => group.key === activeTrialKey) ?? null;
  const selectedRun =
    (selectedRunId === null
      ? undefined
      : selectedGroup?.runs.find((run) => run.id === selectedRunId)) ??
    (activeRun !== null && selectedGroup?.runs.some((run) => run.id === activeRun.id)
      ? activeRun
      : undefined) ??
    selectedGroup?.runs.at(-1) ??
    preferredRun;
  return { activeRun, activeTrialKey, selectedGroup, selectedRun };
}

export function useColumnRunSelection(participant: EvalParticipantView) {
  const trialGroups = useMemo(() => groupRunsByTrial(participant.runs), [participant.runs]);
  const [selectedTrialKey, setSelectedTrialKey] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const { activeRun, activeTrialKey, selectedGroup, selectedRun } = selectColumnRun(
    participant,
    trialGroups,
    selectedTrialKey,
    selectedRunId,
  );
  const selectTrial = (key: string) => {
    setSelectedTrialKey(key);
    setSelectedRunId(null);
  };
  return {
    activeRun,
    trialGroups,
    activeTrialKey,
    selectedGroup,
    selectedRun,
    selectTrial,
    selectRun: setSelectedRunId,
  };
}

export function EvalColumnTrialBar({
  participantId,
  latestRunStatus,
  trialGroups,
  activeTrialKey,
  selectedGroup,
  selectedRun,
  report,
  benchRepeatCount,
  hasSuite,
  showTrialMeta,
  verdict,
  benchStatus,
  onSelectTrial,
  onSelectRun,
  onSetWinner,
}: {
  participantId: string;
  latestRunStatus: EvalRunStatus | null;
  trialGroups: TrialRunGroup[];
  activeTrialKey: string | null;
  selectedGroup: TrialRunGroup | null;
  selectedRun: EvalRunView | null;
  report: EvalExperimentReport | null;
  benchRepeatCount: number;
  hasSuite: boolean;
  showTrialMeta: boolean;
  verdict: EvalVerdict;
  benchStatus: EvalBenchStatus;
  onSelectTrial: (key: string) => void;
  onSelectRun: (runId: string) => void;
  onSetWinner: (participantId: string) => void;
}) {
  const hasCriteria = report ? reportHasCriteria(report) : false;
  const trial = selectedRun ? trialForRun(report, participantId, selectedRun) : null;
  const outcome = trial ? trialOutcome(trial, hasCriteria) : null;
  const score = trial?.scores.score ?? null;
  const isLatestTrialRun = trial?.trial.latestRun?.id === selectedRun?.id;
  const showOutcome =
    Boolean(outcome) &&
    isLatestTrialRun &&
    selectedRun?.status === 'completed' &&
    outcome !== 'pending' &&
    outcome !== 'not_started' &&
    (hasCriteria || score !== null);
  const isWinner = verdict.outcome === 'winner' && verdict.winnerParticipantId === participantId;
  const canSetWinner = benchStatus === 'completed' && latestRunStatus === 'completed' && !isWinner;
  const showTrialBar =
    trialGroups.length > 0 &&
    (trialGroups.length > 1 ||
      (selectedGroup?.runs.length ?? 0) > 1 ||
      showTrialMeta ||
      Boolean(showOutcome) ||
      canSetWinner ||
      isWinner);
  if (!showTrialBar) {
    return null;
  }

  let trialSelector: ReactNode = null;
  if (selectedGroup) {
    if (trialGroups.length > 1) {
      trialSelector = (
        <Select
          items={trialGroups.map((group) => ({
            value: group.key,
            label: trialLabel(group, report, benchRepeatCount),
          }))}
          value={activeTrialKey ?? undefined}
          onValueChange={(value) => {
            if (typeof value === 'string') {
              onSelectTrial(value);
            }
          }}
        >
          <SelectTrigger
            size="sm"
            className="h-6 max-w-52 rounded-md px-1.5 py-0 text-[11px]"
            aria-label="Trial case and repeat"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {trialGroups.map((group) => (
              <SelectItem key={group.key} value={group.key} className="text-xs">
                {trialLabel(group, report, benchRepeatCount)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      );
    } else if (showTrialMeta || hasSuite) {
      trialSelector = (
        <span className="max-w-52 truncate text-muted-foreground" title={selectedGroup.caseId}>
          {trialLabel(selectedGroup, report, benchRepeatCount)}
        </span>
      );
    }
  }

  let runSelector: ReactNode = null;
  if (selectedGroup && selectedGroup.runs.length > 1) {
    runSelector = (
      <Select
        items={selectedGroup.runs.map((run) => ({
          value: run.id,
          label: `Run ${run.attempt} · ${runStatusLabel(run.status)}`,
        }))}
        value={selectedRun?.id}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            onSelectRun(value);
          }
        }}
      >
        <SelectTrigger
          size="sm"
          className="h-6 w-auto rounded-md px-1.5 py-0 text-[11px]"
          aria-label="Run history"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent align="start">
          {selectedGroup.runs.map((run) => (
            <SelectItem key={run.id} value={run.id} className="text-xs">
              <span className="flex items-center gap-1.5">
                <span>Run {run.attempt}</span>
                <span className="text-muted-foreground">
                  {runStatusLabel(run.status)} · {relativeTimeText(run.createdAt)}
                </span>
              </span>
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    );
  } else if (selectedRun) {
    runSelector = (
      <span className="text-muted-foreground" title={relativeTimeText(selectedRun.createdAt)}>
        Run {selectedRun.attempt} · {relativeTimeText(selectedRun.createdAt)}
      </span>
    );
  }

  let winnerBadge: ReactNode = null;
  if (isWinner) {
    winnerBadge = (
      <Badge
        variant="outline"
        className="gap-1 border-status-ok/30 bg-status-ok/10 text-[10px] text-status-ok"
      >
        <AwardIcon className="size-3" />
        Winner
      </Badge>
    );
  } else if (canSetWinner) {
    winnerBadge = (
      <Button
        type="button"
        variant="ghost"
        size="xs"
        className="h-5 gap-1 px-1.5 text-[10px]"
        title="Set this participant as winner"
        onClick={() => onSetWinner(participantId)}
      >
        <AwardIcon className="size-3" />
        Set winner
      </Button>
    );
  }

  return (
    <div className="flex min-h-7 shrink-0 flex-wrap items-center gap-1.5 border-border/40 border-t px-3 py-1 text-[11px]">
      {trialSelector}
      {runSelector}
      {showOutcome && outcome ? (
        <Badge variant="outline" className={`text-[10px] ${outcomeClass(outcome)}`}>
          {outcomeLabel(outcome)}
          {score !== null ? ` · ${score.toFixed(2)}` : ''}
        </Badge>
      ) : null}
      <span className="min-w-0 flex-1" />
      {winnerBadge}
    </div>
  );
}
