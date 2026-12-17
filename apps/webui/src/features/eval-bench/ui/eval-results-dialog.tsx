import type { EvalBenchSnapshot, SetEvalVerdictBody } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { evalBenchReportQuery } from '@/shared/api/eval-lab-report';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { EvalAggregates } from '../lab/ui/eval-aggregates';
import { EvalExportTab } from '../lab/ui/eval-export-tab';
import { EvalMatrix } from '../lab/ui/eval-matrix';
import { EvalOriginBanner } from '../lab/ui/eval-origin-banner';
import { EvalScoresTab } from '../lab/ui/eval-scores-tab';
import { EvalTrialDrawer } from '../lab/ui/eval-trial-drawer';
import { EvalWhyPanel } from '../lab/ui/eval-why-panel';
import { EvalExperimentSummary } from './eval-experiment-summary';

export function EvalResultsDialog({
  orgId,
  benchId,
  snapshot,
  verdictSaving,
  onSaveVerdict,
  onCancelParticipant,
  onClose,
}: {
  orgId: string;
  benchId: string;
  snapshot: EvalBenchSnapshot;
  verdictSaving: boolean;
  onSaveVerdict: (body: SetEvalVerdictBody) => void;
  onCancelParticipant: (participantId: string) => void;
  onClose: () => void;
}) {
  const reportQuery = useQuery(evalBenchReportQuery(orgId, benchId));
  const [tab, setTab] = useState('matrix');
  const [selectedTrialId, setSelectedTrialId] = useState<string | null>(null);
  const report = reportQuery.data;

  return (
    <>
      <Dialog
        open
        onOpenChange={(open) => {
          if (!open) {
            onClose();
          }
        }}
      >
        <DialogContent
          className="flex max-h-[90vh] flex-col sm:max-w-5xl"
          data-testid="eval-results-dialog"
        >
          <DialogHeader>
            <DialogTitle>Results: {snapshot.bench.title}</DialogTitle>
            <DialogDescription>
              Report matrix, aggregates, scores, diagnosis, export, and scorecard publishing for
              this test.
            </DialogDescription>
          </DialogHeader>
          {!report ? (
            <div className="flex min-h-48 items-center justify-center">
              {reportQuery.isPending ? (
                <Spinner className="size-5 text-muted-foreground" />
              ) : (
                <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
                  <p className="text-destructive text-sm" role="alert">
                    Could not load experiment report:{' '}
                    {reportQuery.isError ? reportQuery.error.message : 'unknown error'}
                  </p>
                  <Button variant="outline" size="sm" onClick={() => void reportQuery.refetch()}>
                    Retry report
                  </Button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex shrink-0 flex-col gap-2">
                <EvalOriginBanner orgId={orgId} origin={report.origin} />
                {snapshot.experiment ? (
                  <EvalExperimentSummary
                    experiment={snapshot.experiment}
                    deadlineAt={snapshot.bench.deadlineAt}
                    costCapUnverified={snapshot.bench.costCapUnverified}
                  />
                ) : null}
              </div>
              <Tabs
                value={tab}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    setTab(value);
                  }
                }}
                className="min-h-0 flex-1 gap-0"
              >
                <div className="flex shrink-0 items-center border-b">
                  <TabsList variant="line" className="h-8 overflow-x-auto">
                    <TabsTrigger value="matrix">Report</TabsTrigger>
                    <TabsTrigger value="aggregates">Aggregates</TabsTrigger>
                    <TabsTrigger value="scores">Scores</TabsTrigger>
                    <TabsTrigger value="why">Why</TabsTrigger>
                    <TabsTrigger value="export">Export</TabsTrigger>
                  </TabsList>
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto py-3 pr-1">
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
                  <TabsContent value="why">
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
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>
      {report ? (
        <EvalTrialDrawer
          orgId={orgId}
          benchId={benchId}
          report={report}
          trialId={selectedTrialId}
          pendingCancelId={null}
          onCancelParticipant={onCancelParticipant}
          onClose={() => setSelectedTrialId(null)}
        />
      ) : null}
    </>
  );
}
