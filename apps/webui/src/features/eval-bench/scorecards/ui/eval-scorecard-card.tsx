import type { EvalScorecardSummary } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { evalScorecardQuery } from '@/shared/api/eval-lab-scorecards';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { Spinner } from '@/shared/ui/spinner';
import { downloadScorecardJson, scorecardSuiteLabel, shortHash } from '../model/scorecard-format';
import { scorecardViewData } from '../model/scorecard-view';
import { ScorecardMetricsGrid } from './eval-scorecard-metrics';

interface AgentNameLookup {
  label: (agentId: string | null) => string;
}

export function EvalScorecardCard({
  orgId,
  scorecard,
  agents,
  onView,
}: {
  orgId: string;
  scorecard: EvalScorecardSummary;
  agents: AgentNameLookup;
  onView: (scorecardId: string) => void;
}) {
  const [jsonOpen, setJsonOpen] = useState(false);
  const detailQuery = useQuery(evalScorecardQuery(orgId, scorecard.id));
  const full = detailQuery.data ?? null;
  const data = full ? scorecardViewData(full) : null;
  const agentLabel = agents.label(scorecard.agentId);

  return (
    <Card data-testid={`eval-scorecard-card-${scorecard.id}`}>
      <CardHeader className="gap-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 flex-col gap-1">
            <CardTitle className="min-w-0 break-words">{scorecard.label}</CardTitle>
            {data?.experimentTitle && data.experimentTitle !== scorecard.label ? (
              <span className="text-muted-foreground text-xs">{data.experimentTitle}</span>
            ) : null}
            <div className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline">{scorecardSuiteLabel(scorecard)}</Badge>
              {data?.suiteName ? (
                <span className="text-muted-foreground text-xs">{data.suiteName}</span>
              ) : null}
            </div>
          </div>
          <span className="text-muted-foreground text-xs">
            {relativeTimeText(scorecard.publishedAt)}
          </span>
        </div>
        <div className="flex flex-col gap-0.5 text-muted-foreground text-xs">
          <span>
            Suite hash{' '}
            <code className="font-mono text-[11px]" title={scorecard.suiteHash}>
              {shortHash(scorecard.suiteHash)}
            </code>
          </span>
          <span>
            Variant hash{' '}
            <code className="font-mono text-[11px]" title={scorecard.variantHash}>
              {shortHash(scorecard.variantHash)}
            </code>{' '}
            · Agent {agentLabel}
          </span>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        {detailQuery.isPending ? (
          <div className="flex items-center gap-2 text-muted-foreground text-xs">
            <Spinner className="size-3.5" />
            Loading scorecard snapshot…
          </div>
        ) : null}
        {detailQuery.isError ? (
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-destructive text-xs" role="alert">
              Could not load scorecard snapshot: {detailQuery.error.message}
            </p>
            <Button variant="outline" size="xs" onClick={() => void detailQuery.refetch()}>
              Retry
            </Button>
          </div>
        ) : null}
        {data ? <ScorecardMetricsGrid data={data} /> : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button type="button" size="sm" onClick={() => onView(scorecard.id)}>
            View scorecard
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!full}
            title={
              full ? 'Download scorecard payload as JSON' : 'Snapshot payload is still loading'
            }
            onClick={() => {
              if (full) {
                downloadScorecardJson(full);
              }
            }}
          >
            <DownloadIcon />
            Download JSON
          </Button>
          <Link
            to={studioPath.eval(orgId, scorecard.benchId)}
            className={buttonVariants({ variant: 'ghost', size: 'sm' })}
          >
            <ExternalLinkIcon />
            Experiment
          </Link>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={!full}
            aria-expanded={jsonOpen}
            onClick={() => setJsonOpen((open) => !open)}
          >
            {jsonOpen ? 'Hide raw payload' : 'Show raw payload'}
          </Button>
        </div>
        {jsonOpen && full ? (
          <pre className="max-h-56 overflow-auto rounded-lg border bg-muted/20 p-2.5 font-mono text-[11px] leading-relaxed">
            {JSON.stringify(full.scorecard, null, 2)}
          </pre>
        ) : null}
      </CardContent>
    </Card>
  );
}
