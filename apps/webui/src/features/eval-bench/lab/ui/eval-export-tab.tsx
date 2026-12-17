import type { EvalExperimentReport } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { DownloadIcon } from 'lucide-react';
import { useState } from 'react';
import { evalResultQuery } from '@/shared/api/eval-bench';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { downloadEvalResult, formatStatsCost } from '../../model/eval-format';
import { EvalPublishScorecardCard } from '../../scorecards/ui/eval-publish-scorecard-card';
import { reportWarningList } from '../model/eval-view-model';

function ResultSummary({ schemaVersion }: { schemaVersion: number }) {
  if (schemaVersion === 1) {
    return (
      <p className="rounded-lg border border-status-warn/30 bg-status-warn/5 px-2.5 py-2 text-status-warn text-xs">
        The result endpoint returned legacy schemaVersion 1. Lab exports use schemaVersion 2 with
        suite snapshot, variants, trials, scores, artifacts, aggregates and diagnosis.
      </p>
    );
  }
  return (
    <p className="text-muted-foreground text-xs">
      Result endpoint returns schemaVersion {schemaVersion}. The export includes suite snapshot,
      variants, trials, scores, artifacts, aggregates, determinism and diagnosis data.
    </p>
  );
}

function SchemaBadge({
  pending,
  schemaVersion,
}: {
  pending: boolean;
  schemaVersion: number | null;
}) {
  if (pending) {
    return <Spinner className="size-4" />;
  }
  if (schemaVersion === null) {
    return (
      <Badge variant="outline" className="text-destructive">
        unavailable
      </Badge>
    );
  }
  return <Badge variant="outline">schemaVersion {schemaVersion}</Badge>;
}

export function EvalExportTab({
  orgId,
  benchId,
  report,
}: {
  orgId: string;
  benchId: string;
  report: EvalExperimentReport;
}) {
  const queryClient = useQueryClient();
  const resultQuery = useQuery(evalResultQuery(orgId, benchId));
  const [exporting, setExporting] = useState(false);

  const handleExport = async () => {
    setExporting(true);
    try {
      const result = await queryClient.fetchQuery(evalResultQuery(orgId, benchId));
      downloadEvalResult(result);
      toast.add({ title: 'Experiment report exported' });
    } catch (caught: unknown) {
      toast.add({
        title: 'Could not export result',
        description: caught instanceof Error ? caught.message : 'Request failed',
      });
    } finally {
      setExporting(false);
    }
  };

  const schemaVersion = resultQuery.data?.schemaVersion ?? null;
  const warnings = reportWarningList(report);
  return (
    <div className="flex flex-col gap-4" data-testid="eval-export-tab">
      <Card>
        <CardHeader>
          <CardTitle>Export report</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-muted-foreground text-sm">Report schema</span>
            <SchemaBadge pending={resultQuery.isPending} schemaVersion={schemaVersion} />
            <span className="text-muted-foreground text-xs">
              report contract schemaVersion {report.schemaVersion}
            </span>
          </div>
          {resultQuery.isError ? (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-destructive text-sm" role="alert">
                Could not check result schema: {resultQuery.error.message}
              </p>
              <Button variant="outline" size="xs" onClick={() => void resultQuery.refetch()}>
                Retry
              </Button>
            </div>
          ) : null}
          {schemaVersion !== null ? <ResultSummary schemaVersion={schemaVersion} /> : null}
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" disabled={exporting} onClick={() => void handleExport()}>
              <DownloadIcon />
              {exporting ? 'Exporting…' : 'Download report JSON'}
            </Button>
            <span className="text-muted-foreground text-xs">
              Downloaded as a JSON blob from the result endpoint.
            </span>
          </div>
        </CardContent>
      </Card>
      <Card>
        <CardHeader>
          <CardTitle>Report summary</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-2 text-xs">
          <div className="grid gap-2 sm:grid-cols-2">
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Suite</span>
              <div className="font-medium">
                {report.suite
                  ? `${report.suite.definition.name} · v${report.suite.version}`
                  : 'Single implicit prompt'}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Trials / score rows / artifacts</span>
              <div className="font-medium">
                {report.trials.length} trials · {report.scores.length} scores ·{' '}
                {report.artifacts.length} artifact rows
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Exported at</span>
              <div className="font-medium">{report.exportedAt}</div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Diagnosis</span>
              <div className="font-medium">
                {report.diagnosis.taxonomy.length} taxonomy codes · {report.diagnosis.hints.length}{' '}
                hints
              </div>
            </div>
          </div>
          {warnings.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-status-warn">Warnings</span>
              {warnings.map((warning) => (
                <Badge
                  key={warning}
                  variant="outline"
                  className="border-status-warn/30 text-status-warn"
                >
                  {warning}
                </Badge>
              ))}
            </div>
          ) : null}
          {report.artifacts.length > 0 ? (
            <div className="text-muted-foreground">
              Cost basis sample:{' '}
              {formatStatsCost(
                report.trials.find((trial) => trial.trial.latestRun)?.trial.latestRun?.stats ??
                  null,
              )}
            </div>
          ) : null}
        </CardContent>
      </Card>
      <EvalPublishScorecardCard orgId={orgId} benchId={benchId} report={report} />
    </div>
  );
}
