import type {
  EvalBenchSnapshot,
  EvalExperimentReport,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { EvalAggregates } from '../lab/ui/eval-aggregates';
import { EvalExportTab } from '../lab/ui/eval-export-tab';
import { EvalMatrix } from '../lab/ui/eval-matrix';
import { EvalOriginBanner } from '../lab/ui/eval-origin-banner';
import { EvalScoresTab } from '../lab/ui/eval-scores-tab';
import { EvalTrialDetail } from '../lab/ui/eval-trial-drawer';
import { EvalWhyPanel } from '../lab/ui/eval-why-panel';
import { EvalExperimentSummary } from './eval-experiment-summary';

export function EvalResultsView({
  orgId,
  benchId,
  snapshot,
  report,
  reportPending,
  reportError,
  onRetryReport,
  verdictSaving,
  onSaveVerdict,
  onCancelParticipant,
}: {
  orgId: string;
  benchId: string;
  snapshot: EvalBenchSnapshot;
  report: EvalExperimentReport | undefined;
  reportPending: boolean;
  reportError: Error | null;
  onRetryReport: () => void;
  verdictSaving: boolean;
  onSaveVerdict: (body: SetEvalVerdictBody) => void;
  onCancelParticipant: (participantId: string) => void;
}) {
  const [tab, setTab] = useState('matrix');
  const [selectedTrialId, setSelectedTrialId] = useState<string | null>(null);
  const showSummary = report?.origin.kind === 'agent' || Boolean(snapshot.experiment);

  if (!report) {
    return (
      <div
        className="flex min-h-0 flex-1 items-center justify-center p-6"
        data-testid="eval-results-view"
      >
        {reportPending ? (
          <Spinner className="size-5 text-muted-foreground" />
        ) : (
          <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-destructive text-sm" role="alert">
              Could not load results: {reportError?.message ?? 'unknown error'}
            </p>
            <Button variant="outline" size="sm" onClick={onRetryReport}>
              Retry results
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="eval-results-view">
      {showSummary ? (
        <div className="flex shrink-0 flex-col gap-2 border-border/40 border-b px-3 py-2">
          <EvalOriginBanner orgId={orgId} origin={report.origin} />
          {snapshot.experiment ? (
            <EvalExperimentSummary
              experiment={snapshot.experiment}
              deadlineAt={snapshot.bench.deadlineAt}
              costCapUnverified={snapshot.bench.costCapUnverified}
            />
          ) : null}
        </div>
      ) : null}
      <Tabs
        value={tab}
        onValueChange={(value) => {
          if (typeof value === 'string') {
            setTab(value);
          }
        }}
        className="min-h-0 flex-1 gap-0"
      >
        <div className="flex shrink-0 items-center px-3 py-2">
          <TabsList aria-label="Results sections" className="max-w-full overflow-x-auto">
            <TabsTrigger value="matrix">Matrix</TabsTrigger>
            <TabsTrigger value="aggregates">Aggregates</TabsTrigger>
            <TabsTrigger value="scores">Scores</TabsTrigger>
            <TabsTrigger value="diagnosis">Diagnosis</TabsTrigger>
            <TabsTrigger value="export">Export</TabsTrigger>
          </TabsList>
        </div>
        <div className="flex min-h-0 flex-1">
          <div
            className={`min-h-0 flex-1 overflow-y-auto p-3 ${selectedTrialId ? 'hidden lg:block' : ''}`}
          >
            <TabsContent value="matrix">
              <EvalMatrix report={report} onOpenTrial={setSelectedTrialId} />
            </TabsContent>
            <TabsContent value="aggregates">
              <EvalAggregates orgId={orgId} report={report} />
            </TabsContent>
            <TabsContent value="scores">
              <EvalScoresTab
                orgId={orgId}
                benchId={benchId}
                snapshot={snapshot}
                report={report}
                verdictSaving={verdictSaving}
                onSaveVerdict={onSaveVerdict}
              />
            </TabsContent>
            <TabsContent value="diagnosis">
              <EvalWhyPanel
                orgId={orgId}
                benchId={benchId}
                report={report}
                onOpenTrial={setSelectedTrialId}
              />
            </TabsContent>
            <TabsContent value="export">
              <EvalExportTab orgId={orgId} benchId={benchId} report={report} />
            </TabsContent>
          </div>
          {selectedTrialId ? (
            <aside className="w-full max-w-md shrink-0 overflow-y-auto border-border/40 border-l p-3 lg:w-[420px]">
              <EvalTrialDetail
                orgId={orgId}
                benchId={benchId}
                report={report}
                trialId={selectedTrialId}
                pendingCancelId={null}
                onCancelParticipant={onCancelParticipant}
                onClose={() => setSelectedTrialId(null)}
              />
            </aside>
          ) : null}
        </div>
      </Tabs>
    </div>
  );
}
