import type { EvalExperimentReport } from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { CopyIcon, DownloadIcon, LinkIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { evalResultQuery } from '@/shared/api/eval-bench';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { toast } from '@/shared/ui/toast';
import { downloadEvalResult } from '../../model/eval-format';
import { EvalPublishScorecardCard } from '../../scorecards/ui/eval-publish-scorecard-card';
import { downloadEvalText, evalSummaryMarkdown, evalTrialsCsv } from '../model/eval-export-format';
import { reportWarningList } from '../model/eval-view-model';

type CopiedKind = 'summary' | 'link' | null;

function resultsLink(): string {
  const url = new URL(window.location.href);
  url.searchParams.set('view', 'results');
  return url.toString();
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
  const [exporting, setExporting] = useState(false);
  const [copied, setCopied] = useState<CopiedKind>(null);
  const warnings = reportWarningList(report);

  useEffect(() => {
    if (copied === null) {
      return;
    }
    const timer = setTimeout(() => setCopied(null), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const copyText = (kind: Exclude<CopiedKind, null>, text: string) => {
    void navigator.clipboard
      .writeText(text)
      .then(() => setCopied(kind))
      .catch((caught: unknown) => {
        toast.add({
          title: 'Could not copy to clipboard',
          description: caught instanceof Error ? caught.message : 'Clipboard unavailable',
        });
      });
  };

  const handleCopySummary = () => {
    copyText('summary', evalSummaryMarkdown(report));
  };

  const handleCopyLink = () => {
    copyText('link', resultsLink());
  };

  const handleCsv = () => {
    downloadEvalText(
      report.bench.title,
      'trials.csv',
      'text/csv;charset=utf-8',
      evalTrialsCsv(report),
    );
  };

  const handleExport = async () => {
    setExporting(true);
    try {
      const result = await queryClient.fetchQuery(evalResultQuery(orgId, benchId));
      downloadEvalResult(result);
    } catch (caught: unknown) {
      toast.add({
        title: 'Could not export result',
        description: caught instanceof Error ? caught.message : 'Request failed',
      });
    } finally {
      setExporting(false);
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="eval-export-tab">
      <Card>
        <CardHeader>
          <CardTitle>Share &amp; export</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="text-muted-foreground text-xs">
            Copy a concise Markdown summary for docs and chat, share a link that opens these
            results, or download the trial data as CSV or JSON.
          </p>
          {warnings.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-status-warn text-xs">Warnings</span>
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
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" size="sm" onClick={handleCopySummary}>
              <CopyIcon />
              {copied === 'summary' ? 'Summary copied' : 'Copy Markdown summary'}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleCopyLink}>
              <LinkIcon />
              {copied === 'link' ? 'Link copied' : 'Copy results link'}
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={handleCsv}>
              <DownloadIcon />
              Download CSV
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={exporting}
              onClick={() => void handleExport()}
            >
              <DownloadIcon />
              {exporting ? 'Exporting…' : 'Download JSON'}
            </Button>
          </div>
          <details className="text-muted-foreground text-xs">
            <summary className="cursor-pointer select-none hover:text-foreground">
              JSON export details
            </summary>
            <p className="mt-1.5">
              The JSON export includes the suite snapshot, variants, participants, trials, scores,
              artifacts, aggregates, determinism, and diagnosis data.
            </p>
          </details>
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
                  : 'Single prompt'}
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Participants / trials</span>
              <div className="font-medium">
                {report.participants.length} participants · {report.trials.length} trials
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Scores / artifacts</span>
              <div className="font-medium">
                {report.scores.length} scores · {report.artifacts.length} artifacts
              </div>
            </div>
            <div className="rounded-lg border border-border/60 bg-muted/10 px-2.5 py-2">
              <span className="text-muted-foreground">Snapshot generated</span>
              <div className="font-medium" title={report.exportedAt}>
                {relativeTimeText(report.exportedAt)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
      <EvalPublishScorecardCard orgId={orgId} benchId={benchId} report={report} />
    </div>
  );
}
