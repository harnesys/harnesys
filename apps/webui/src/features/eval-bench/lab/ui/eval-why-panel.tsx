import type { EvalExperimentReport } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { hintLabel, taxonomyBadgeClass, taxonomyLabel } from '../model/eval-diagnosis-model';
import { caseTitle, NO_CRITERIA_HINT, reportHasCriteria } from '../model/eval-view-model';
import { EvalWhyCompare } from './eval-why-compare';

function EvidenceTrialButtons({
  trialIds,
  onOpenTrial,
}: {
  trialIds: readonly string[];
  onOpenTrial: (trialId: string) => void;
}) {
  if (trialIds.length === 0) {
    return null;
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      <span className="text-[10px] text-muted-foreground uppercase tracking-wide">Evidence</span>
      {trialIds.map((trialId) => (
        <Button
          key={trialId}
          type="button"
          variant="outline"
          size="xs"
          className="font-mono text-[10px]"
          title={trialId}
          onClick={() => onOpenTrial(trialId)}
        >
          {trialId.slice(0, 8)}…
        </Button>
      ))}
    </span>
  );
}

function FlakyCases({
  report,
  onOpenTrial,
}: {
  report: EvalExperimentReport;
  onOpenTrial: (trialId: string) => void;
}) {
  if (report.flaky.length === 0) {
    return null;
  }
  const labels = new Map(
    report.participants.map((participant) => [participant.id, participant.label]),
  );
  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium text-sm">Flaky cases</h2>
      <div className="flex flex-col gap-1.5">
        {report.flaky.map((entry) => (
          <div
            key={`${entry.participantId}-${entry.caseId}`}
            className="flex flex-wrap items-center gap-2 rounded-lg border border-status-warn/30 bg-status-warn/5 px-2.5 py-2 text-xs"
          >
            <Badge variant="outline" className="border-status-warn/30 text-status-warn">
              {labels.get(entry.participantId) ?? 'Participant'} · {caseTitle(report, entry.caseId)}
            </Badge>
            <EvidenceTrialButtons trialIds={entry.trialIds} onOpenTrial={onOpenTrial} />
          </div>
        ))}
      </div>
    </section>
  );
}

export function EvalWhyPanel({
  orgId,
  benchId,
  report,
  onOpenTrial,
}: {
  orgId: string;
  benchId: string;
  report: EvalExperimentReport;
  onOpenTrial: (trialId: string) => void;
}) {
  const hasCriteria = reportHasCriteria(report);
  return (
    <div className="flex flex-col gap-5" data-testid="eval-why-panel">
      {!hasCriteria ? (
        <p className="rounded-lg border border-border/60 bg-muted/20 px-2.5 py-2 text-muted-foreground text-xs">
          {NO_CRITERIA_HINT}
        </p>
      ) : null}
      <section className="flex flex-col gap-2">
        <h2 className="font-medium text-sm">Failure reasons</h2>
        {report.diagnosis.taxonomy.length === 0 ? (
          <p className="text-muted-foreground text-xs">No failure taxonomy signals recorded.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {report.diagnosis.taxonomy.map((entry) => (
              <div
                key={entry.code}
                className="flex flex-wrap items-center gap-2 rounded-lg border border-border/60 bg-card/40 px-2.5 py-2 text-xs"
              >
                <Badge variant="outline" className={taxonomyBadgeClass(entry.code)}>
                  {taxonomyLabel(entry.code)}
                </Badge>
                <span className="font-medium">
                  {entry.count} trial{entry.count === 1 ? '' : 's'}
                </span>
                <EvidenceTrialButtons trialIds={entry.exampleTrialIds} onOpenTrial={onOpenTrial} />
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="flex flex-col gap-2">
        <h2 className="flex flex-wrap items-center gap-2 font-medium text-sm">
          Diagnostic hints
          <Badge variant="outline" className="text-[10px] text-muted-foreground">
            heuristic
          </Badge>
        </h2>
        {report.diagnosis.hints.length === 0 ? (
          <p className="text-muted-foreground text-xs">No heuristic hints were raised.</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {report.diagnosis.hints.map((hint, index) => (
              <div
                key={`${hint.kind}-${index}`}
                className="flex flex-col gap-1 rounded-lg border border-border/60 bg-card/40 px-2.5 py-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="border-status-warn/30 text-status-warn">
                    {hintLabel(hint)}
                  </Badge>
                  <span className="font-medium">
                    {hint.count} trial{hint.count === 1 ? '' : 's'}
                  </span>
                  <span className="text-muted-foreground">{hint.message}</span>
                </div>
                <EvidenceTrialButtons trialIds={hint.trialIds} onOpenTrial={onOpenTrial} />
              </div>
            ))}
          </div>
        )}
      </section>
      <FlakyCases report={report} onOpenTrial={onOpenTrial} />
      <EvalWhyCompare orgId={orgId} benchId={benchId} report={report} />
    </div>
  );
}
