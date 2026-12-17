import { useQuery } from '@tanstack/react-query';
import { AwardIcon } from 'lucide-react';
import { Link } from 'react-router';
import { evalScorecardsQuery } from '@/shared/api/eval-lab-scorecards';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { Spinner } from '@/shared/ui/spinner';
import { scorecardSuiteLabel, shortHash } from '../model/scorecard-format';

const MAX_INSPECTOR_SCORECARDS = 5;

export function AgentScorecardsSection({
  orgId,
  agentId,
  variantHash,
}: {
  orgId: string;
  agentId: string;
  variantHash?: string;
}) {
  const query = useQuery(
    evalScorecardsQuery(orgId, { agentId, variantHash: variantHash || undefined }),
  );
  const scorecards = query.data?.items ?? [];
  const visible = scorecards.slice(0, MAX_INSPECTOR_SCORECARDS);
  const allLink = studioPath.evalScorecards(orgId, { agentId, variantHash });
  return (
    <section
      className="mt-7 flex flex-col gap-2"
      data-testid="agent-benchmark-scorecards"
      aria-label="Benchmark scorecards"
    >
      <div className="flex h-6 items-center gap-2 px-1.5">
        <h2 className="truncate font-medium text-[11px] text-muted-foreground">
          Benchmark scorecards
        </h2>
        {query.isSuccess ? (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70 tabular-nums">
            {scorecards.length}
          </span>
        ) : null}
        <Link
          to={allLink}
          className="ml-auto shrink-0 px-1 text-[10px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
        >
          View all
        </Link>
      </div>

      {query.isPending ? (
        <div className="flex items-center gap-2 px-1.5 text-[11px] text-muted-foreground">
          <Spinner className="size-3" />
          Loading scorecards…
        </div>
      ) : null}

      {query.isError ? (
        <div className="flex flex-col items-start gap-1.5 px-1.5">
          <p className="text-[11px] text-destructive" role="alert">
            Could not load scorecards: {query.error.message}
          </p>
          <Button variant="outline" size="xs" onClick={() => void query.refetch()}>
            Retry
          </Button>
        </div>
      ) : null}

      {query.isSuccess && scorecards.length === 0 ? (
        <p className="px-1.5 text-[11px] text-muted-foreground leading-snug">
          No published benchmark scorecards for this agent yet. Run an experiment in{' '}
          <Link
            to={studioPath.evalNew(orgId, agentId)}
            className="underline underline-offset-2 hover:text-foreground"
          >
            New eval
          </Link>{' '}
          and publish a scorecard from the completed experiment&apos;s Export tab.
        </p>
      ) : null}

      {visible.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {visible.map((scorecard) => (
            <li key={scorecard.id}>
              <Link
                to={studioPath.evalScorecard(orgId, scorecard.id)}
                className="flex flex-col gap-0.5 rounded-lg border border-border/60 bg-muted/10 px-2 py-1.5 transition-colors hover:bg-muted/30"
                data-testid={`agent-scorecard-${scorecard.id}`}
              >
                <span className="flex items-center gap-1.5">
                  <AwardIcon className="size-3 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 truncate font-medium text-[12px]">
                    {scorecard.label}
                  </span>
                </span>
                <span className="pl-[18px] text-[10px] text-muted-foreground">
                  {scorecardSuiteLabel(scorecard)} · {shortHash(scorecard.variantHash)} ·{' '}
                  {relativeTimeText(scorecard.publishedAt)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : null}

      {scorecards.length > visible.length ? (
        <Link
          to={allLink}
          className="px-1.5 text-[11px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          View all {scorecards.length} scorecards
        </Link>
      ) : null}
    </section>
  );
}
