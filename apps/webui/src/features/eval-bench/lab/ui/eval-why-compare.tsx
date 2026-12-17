import type { EvalExperimentReport, EvalTrialReport } from '@harnesys/contracts';
import { useState } from 'react';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { caseTitle, outcomeLabel, trialOutcome } from '../model/eval-view-model';
import { EvalArtifactDiff } from './eval-artifact-diff';
import { EvalPhaseCompare } from './eval-phase-compare';

function TrialSelect({
  label,
  value,
  items,
  onChange,
}: {
  label: string;
  value: string;
  items: Array<{ value: string; label: string }>;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {label}
      </span>
      <Select
        items={items}
        value={value || undefined}
        onValueChange={(next) => {
          if (typeof next === 'string') {
            onChange(next);
          }
        }}
      >
        <SelectTrigger className="w-full" aria-label={label}>
          <SelectValue placeholder="Select trial" />
        </SelectTrigger>
        <SelectContent align="start">
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function orderedCaseIds(report: EvalExperimentReport): string[] {
  const caseIds: string[] = [];
  for (const entry of report.suite?.definition.cases ?? []) {
    caseIds.push(entry.id);
  }
  for (const trial of report.trials) {
    if (!caseIds.includes(trial.trial.caseId)) {
      caseIds.push(trial.trial.caseId);
    }
  }
  return caseIds;
}

export function EvalWhyCompare({
  orgId,
  benchId,
  report,
}: {
  orgId: string;
  benchId: string;
  report: EvalExperimentReport;
}) {
  const [selectedCaseId, setSelectedCaseId] = useState('');
  const [leftTrialId, setLeftTrialId] = useState('');
  const [rightTrialId, setRightTrialId] = useState('');
  const participantLabels = new Map(
    report.participants.map((participant) => [participant.id, participant.label]),
  );
  const caseIds = orderedCaseIds(report);
  const effectiveCaseId = caseIds.includes(selectedCaseId) ? selectedCaseId : (caseIds[0] ?? '');
  const caseTrials = report.trials.filter((trial) => trial.trial.caseId === effectiveCaseId);
  const caseItems = caseIds.map((caseId) => ({
    value: caseId,
    label: `${caseTitle(report, caseId)} (${caseId})`,
  }));
  const trialItems = caseTrials.map((trial) => ({
    value: trial.trial.id,
    label: `${participantLabels.get(trial.trial.participantId) ?? 'Participant'} · repeat ${trial.trial.repeatIndex} · ${outcomeLabel(trialOutcome(trial))}`,
  }));
  const defaultLeft = caseTrials[0]?.trial.id ?? '';
  const defaultRight = caseTrials[1]?.trial.id ?? defaultLeft;
  const leftId = caseTrials.some((trial) => trial.trial.id === leftTrialId)
    ? leftTrialId
    : defaultLeft;
  const rightId = caseTrials.some((trial) => trial.trial.id === rightTrialId)
    ? rightTrialId
    : defaultRight;
  const leftTrial = caseTrials.find((trial) => trial.trial.id === leftId) ?? null;
  const rightTrial = caseTrials.find((trial) => trial.trial.id === rightId) ?? null;
  const leftLabel = leftTrial ? trialLabel(participantLabels, leftTrial) : 'Left trial';
  const rightLabel = rightTrial ? trialLabel(participantLabels, rightTrial) : 'Right trial';

  return (
    <section className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="font-medium text-sm">Case compare</h2>
        <div className="min-w-64">
          <Select
            items={caseItems}
            value={effectiveCaseId || undefined}
            onValueChange={(next) => {
              if (typeof next === 'string') {
                setSelectedCaseId(next);
                setLeftTrialId('');
                setRightTrialId('');
              }
            }}
          >
            <SelectTrigger className="w-full" aria-label="Compare case">
              <SelectValue placeholder="Select case" />
            </SelectTrigger>
            <SelectContent align="start">
              {caseItems.map((item) => (
                <SelectItem key={item.value} value={item.value}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
      {caseTrials.length === 0 ? (
        <p className="text-muted-foreground text-xs">No trials planned for this case yet.</p>
      ) : (
        <>
          <div className="grid gap-3 md:grid-cols-2">
            <TrialSelect
              label="Left trial"
              value={leftId}
              items={trialItems}
              onChange={setLeftTrialId}
            />
            <TrialSelect
              label="Right trial"
              value={rightId}
              items={trialItems}
              onChange={setRightTrialId}
            />
          </div>
          {leftTrial && rightTrial ? (
            <EvalArtifactDiff
              leftLabel={leftLabel}
              rightLabel={rightLabel}
              leftArtifacts={leftTrial.artifacts}
              rightArtifacts={rightTrial.artifacts}
            />
          ) : null}
          <EvalPhaseCompare
            orgId={orgId}
            benchId={benchId}
            trials={caseTrials}
            participantLabels={participantLabels}
          />
        </>
      )}
    </section>
  );
}

function trialLabel(
  participantLabels: ReadonlyMap<string, string>,
  trial: EvalTrialReport,
): string {
  return `${participantLabels.get(trial.trial.participantId) ?? 'Participant'} · repeat ${trial.trial.repeatIndex}`;
}
