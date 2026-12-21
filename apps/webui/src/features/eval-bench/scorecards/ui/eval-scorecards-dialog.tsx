import type { EvalScorecardSummary, EvalScorecardsResponse } from '@harnesys/contracts';
import { type UseQueryResult, useQuery } from '@tanstack/react-query';
import { AwardIcon, FileUpIcon, RefreshCwIcon } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { topLevelAgents } from '@/entities/agent';
import { orgScopedAgentsQuery } from '@/shared/api/agents';
import { evalScorecardsQuery } from '@/shared/api/eval-lab-scorecards';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { Spinner } from '@/shared/ui/spinner';
import { EvalSuiteImportDialog } from '../../suites/ui/eval-suite-import-dialog';
import { EvalScorecardCard } from './eval-scorecard-card';
import { EvalScorecardDetailLoader } from './eval-scorecard-detail-loader';
import { EvalScorecardFilters, type ScorecardFilterValues } from './eval-scorecard-filters';

function sortScorecards(items: EvalScorecardSummary[]): EvalScorecardSummary[] {
  return [...items].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

function hasActiveFilters(filters: ScorecardFilterValues): boolean {
  return Boolean(filters.agentId.trim() || filters.suiteKey.trim() || filters.variantHash.trim());
}

function ScorecardList({
  orgId,
  query,
  agents,
  filters,
  onView,
}: {
  orgId: string;
  query: UseQueryResult<EvalScorecardsResponse, Error>;
  agents: Array<{ id: string; name: string }>;
  filters: ScorecardFilterValues;
  onView: (scorecardId: string) => void;
}) {
  const agentLabel = (agentId: string | null) => {
    if (!agentId) {
      return 'No agent';
    }
    const found = agents.find((agent) => agent.id === agentId);
    return found ? found.name : `${agentId.slice(0, 8)}…`;
  };
  if (query.isPending) {
    return (
      <div className="flex items-center justify-center py-12 text-muted-foreground">
        <Spinner className="size-5" />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
        <p className="text-destructive text-sm" role="alert">
          Could not load scorecards: {query.error.message}
        </p>
        <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
          Retry
        </Button>
      </div>
    );
  }
  const items = sortScorecards(query.data.items);
  if (items.length === 0) {
    return (
      <div className="flex flex-col items-center gap-1 rounded-lg border border-dashed px-4 py-10 text-center">
        <AwardIcon className="size-5 text-muted-foreground" />
        <p className="font-medium text-sm">
          {hasActiveFilters(filters) ? 'No scorecards match these filters' : 'No scorecards yet'}
        </p>
        <p className="max-w-md text-muted-foreground text-xs">
          {hasActiveFilters(filters)
            ? 'Clear the filters or publish a scorecard from a completed experiment.'
            : 'Open a completed suite experiment, then use Export → Publish scorecard to freeze a snapshot here.'}
        </p>
      </div>
    );
  }
  return (
    <div className="grid gap-4 lg:grid-cols-2" data-testid="eval-scorecard-list">
      {items.map((scorecard) => (
        <EvalScorecardCard
          key={scorecard.id}
          orgId={orgId}
          scorecard={scorecard}
          agents={{ label: agentLabel }}
          onView={onView}
        />
      ))}
    </div>
  );
}

export function EvalScorecardsDialog({
  orgId,
  onClose,
  onOpenSuite,
}: {
  orgId: string;
  onClose: () => void;
  onOpenSuite: (suiteId: string) => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [importOpen, setImportOpen] = useState(false);
  const filters: ScorecardFilterValues = {
    agentId: searchParams.get('agentId') ?? '',
    suiteKey: searchParams.get('suiteKey') ?? '',
    variantHash: searchParams.get('variantHash') ?? '',
  };
  const selectedScorecardId = searchParams.get('scorecardId');
  const agentsQuery = useQuery(orgScopedAgentsQuery(orgId));
  const allAgents = agentsQuery.data?.items ?? [];
  const agents = topLevelAgents(allAgents);
  const scorecardsQuery = useQuery(
    evalScorecardsQuery(orgId, {
      agentId: filters.agentId || undefined,
      suiteKey: filters.suiteKey || undefined,
      variantHash: filters.variantHash || undefined,
    }),
  );

  const updateSearch = (mutate: (params: URLSearchParams) => void) => {
    const next = new URLSearchParams(searchParams);
    mutate(next);
    setSearchParams(next, { replace: true });
  };

  const updateFilters = (next: ScorecardFilterValues) => {
    updateSearch((params) => {
      if (next.agentId.trim()) {
        params.set('agentId', next.agentId.trim());
      } else {
        params.delete('agentId');
      }
      if (next.suiteKey.trim()) {
        params.set('suiteKey', next.suiteKey.trim());
      } else {
        params.delete('suiteKey');
      }
      if (next.variantHash.trim()) {
        params.set('variantHash', next.variantHash.trim());
      } else {
        params.delete('variantHash');
      }
    });
  };

  const openScorecard = (scorecardId: string) => {
    updateSearch((params) => {
      params.set('scorecardId', scorecardId);
    });
  };

  const closeScorecard = () => {
    updateSearch((params) => {
      params.delete('scorecardId');
    });
  };

  const nameForAgent = (agentId: string | null) => {
    if (!agentId) {
      return 'No agent';
    }
    const found = allAgents.find((agent) => agent.id === agentId);
    return found ? found.name : `${agentId.slice(0, 8)}…`;
  };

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
          className="flex max-h-[88vh] flex-col sm:max-w-5xl"
          data-testid="eval-scorecards-dialog"
        >
          <DialogHeader>
            <DialogTitle>Benchmark scorecards</DialogTitle>
            <DialogDescription>
              Immutable org-local scorecards published from completed eval experiments. Each
              snapshot is pinned to a suite version/hash and variant snapshot hash; later suite
              edits or agent changes do not rewrite it.
            </DialogDescription>
          </DialogHeader>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <Button
              variant="ghost"
              size="icon-sm"
              title="Refresh scorecards"
              aria-label="Refresh scorecards"
              disabled={scorecardsQuery.isFetching}
              onClick={() => void scorecardsQuery.refetch()}
            >
              <RefreshCwIcon className={scorecardsQuery.isFetching ? 'animate-spin' : undefined} />
            </Button>
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}>
              <FileUpIcon />
              Import suite JSON
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto pr-1">
            <div className="flex flex-col gap-4">
              <EvalScorecardFilters
                agents={agents}
                values={filters}
                onChange={updateFilters}
                onClear={() => updateFilters({ agentId: '', suiteKey: '', variantHash: '' })}
              />
              <ScorecardList
                orgId={orgId}
                query={scorecardsQuery}
                agents={allAgents}
                filters={filters}
                onView={openScorecard}
              />
            </div>
          </div>
        </DialogContent>
      </Dialog>
      {importOpen ? (
        <EvalSuiteImportDialog
          orgId={orgId}
          onClose={() => setImportOpen(false)}
          onOpenSuite={(suiteId) => {
            setImportOpen(false);
            onOpenSuite(suiteId);
          }}
        />
      ) : null}
      {selectedScorecardId ? (
        <EvalScorecardDetailLoader
          key={selectedScorecardId}
          orgId={orgId}
          scorecardId={selectedScorecardId}
          agentLabel={nameForAgent}
          onClose={closeScorecard}
        />
      ) : null}
    </>
  );
}
