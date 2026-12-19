import type { AgentPublic, EvalBenchSnapshot, EvalVariantView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useLocation, useSearchParams } from 'react-router';
import { orgScopedAgentsQuery } from '@/shared/api';
import { evalVariantsQuery } from '@/shared/api/eval-lab';
import { evalBenchReportQuery } from '@/shared/api/eval-lab-report';
import { toast } from '@/shared/ui/toast';
import { failedTrialIds } from '../lab/model/eval-view-model';
import { isEvalLabExperiment } from '../model/eval-format';
import { useEvalBenchViewActions } from '../model/use-eval-bench-view-actions';
import { useEvalStream } from '../model/use-eval-stream';
import { EvalBenchBanners } from './eval-bench-banners';
import { EvalBenchBoard } from './eval-bench-board';
import { EvalBenchDialogs } from './eval-bench-dialogs';
import { EvalBenchHeader, type EvalBenchViewMode } from './eval-bench-header';
import { EvalResultsView } from './eval-results-view';

export function EvalBenchView({
  orgId,
  benchId,
  snapshot,
  isFetching,
  refreshError,
  onRefresh,
}: {
  orgId: string;
  benchId: string;
  snapshot: EvalBenchSnapshot;
  isFetching: boolean;
  refreshError: Error | null;
  onRefresh: () => void;
}) {
  const [searchParams, setSearchParams] = useSearchParams();
  const location = useLocation();
  const view: EvalBenchViewMode = searchParams.get('view') === 'results' ? 'results' : 'board';
  const changeView = (next: EvalBenchViewMode) => {
    const params = new URLSearchParams(searchParams);
    if (next === 'results') {
      params.set('view', 'results');
    } else {
      params.delete('view');
    }
    setSearchParams(params, { replace: true });
  };
  const stream = useEvalStream(orgId, benchId);
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const variantsQuery = useQuery({ ...evalVariantsQuery(orgId), enabled: Boolean(orgId) });
  const [addOpen, setAddOpen] = useState(() => {
    const state = location.state as { openAddParticipant?: boolean } | null;
    return Boolean(state?.openAddParticipant) && snapshot.participants.length === 0;
  });
  const [promptOpen, setPromptOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [promoteVariant, setPromoteVariant] = useState<EvalVariantView | null>(null);
  const participants = [...snapshot.participants].sort(
    (left, right) => left.position - right.position,
  );
  const hasAnyRuns =
    participants.some((participant) => participant.runs.length > 0) ||
    (snapshot.experiment?.trialCount ?? 0) > 0;
  const reportQuery = useQuery({
    ...evalBenchReportQuery(orgId, benchId),
    enabled: Boolean(orgId && benchId) && (view === 'results' || hasAnyRuns),
  });
  const agents = agentsQuery.data?.items ?? [];
  const variants = variantsQuery.data?.items ?? [];
  const agentsById = new Map<string, AgentPublic>(agents.map((agent) => [agent.id, agent]));
  const variantsById = new Map<string, EvalVariantView>(
    variants.map((variant) => [variant.id, variant]),
  );
  const running = snapshot.bench.status === 'running';
  const showTrialMeta = isEvalLabExperiment(snapshot.bench, participants);
  const failedIds = reportQuery.data ? failedTrialIds(reportQuery.data) : [];
  const {
    pending,
    retryingFailed,
    starting,
    rerunning,
    cancelling,
    verdictSaving,
    archiving,
    handleAdd,
    handleUpdateBench,
    handleDuplicate,
    handleRemove,
    handleRun,
    handleCancelParticipant,
    handleStart,
    handleRerun,
    handleCancelBench,
    handleReset,
    handleVerdict,
    handleSetWinner,
    handleOpenSettings,
    handleDuplicateEval,
    handleDeleteEval,
    handleSetArchived,
    handleRunFailed,
  } = useEvalBenchViewActions({
    orgId,
    benchId,
    snapshot,
    participants,
    streamReset: stream.reset,
  });

  const prevStatusRef = useRef(snapshot.bench.status);
  useEffect(() => {
    const previous = prevStatusRef.current;
    prevStatusRef.current = snapshot.bench.status;
    if (previous !== 'running' || snapshot.bench.status === 'running') {
      return;
    }
    const failed = snapshot.participants.filter((participant) => {
      const status = participant.latestRun?.status;
      return status === 'failed' || status === 'timed_out' || status === 'cancelled';
    }).length;
    const completed = snapshot.bench.status === 'completed';
    let description = `All ${snapshot.participants.length} participants finished.`;
    if (failed > 0) {
      description = `${failed} participant${failed === 1 ? '' : 's'} had failed or cancelled runs.`;
    }
    toast.add({
      title: completed ? 'Eval finished' : 'Eval stopped',
      description,
      actionProps: {
        children: 'Open Results',
        onClick: () => {
          const params = new URLSearchParams(searchParams);
          params.set('view', 'results');
          setSearchParams(params, { replace: true });
        },
      },
    });
  }, [snapshot.bench.status, snapshot.participants, searchParams, setSearchParams]);

  const handleCopyLink = () => {
    const url = new URL(window.location.href);
    url.searchParams.set('view', 'results');
    void navigator.clipboard
      .writeText(url.toString())
      .then(() => toast.add({ title: 'Results link copied' }))
      .catch((caught: unknown) => {
        toast.add({
          title: 'Could not copy link',
          description: caught instanceof Error ? caught.message : 'Clipboard unavailable',
        });
      });
  };

  return (
    <>
      <EvalBenchHeader
        snapshot={snapshot}
        view={view}
        onViewChange={changeView}
        isFetching={isFetching}
        starting={starting}
        rerunning={rerunning}
        cancelling={cancelling}
        onRefresh={onRefresh}
        onCopyLink={handleCopyLink}
        onStart={handleStart}
        onRerun={handleRerun}
        onCancel={handleCancelBench}
        onAddColumn={() => setAddOpen(true)}
        onDuplicate={handleDuplicateEval}
        onEditPrompt={() => setPromptOpen(true)}
        onReset={() => setResetOpen(true)}
        onDelete={() => setDeleteOpen(true)}
        archiving={archiving}
        onArchive={() => void handleSetArchived(true).catch(() => {})}
        onRestore={() => void handleSetArchived(false).catch(() => {})}
      />
      <EvalBenchBanners
        refreshError={refreshError}
        protocolError={stream.protocolError}
        streamError={stream.status === 'error'}
        onRefresh={onRefresh}
      />
      {view === 'results' ? (
        <EvalResultsView
          orgId={orgId}
          benchId={benchId}
          snapshot={snapshot}
          report={reportQuery.data}
          reportPending={reportQuery.isPending}
          reportError={reportQuery.isError ? reportQuery.error : null}
          onRetryReport={() => void reportQuery.refetch()}
          verdictSaving={verdictSaving}
          onSaveVerdict={handleVerdict}
          onCancelParticipant={handleCancelParticipant}
          onShowBoard={() => changeView('board')}
          onAddParticipant={() => setAddOpen(true)}
          onRunAll={handleStart}
          starting={starting}
          running={running}
          archived={(snapshot.bench.archivedAt ?? null) !== null}
          failedCount={failedIds.length}
          retryingFailed={retryingFailed}
          onRunFailed={() => void handleRunFailed(failedIds)}
        />
      ) : (
        <EvalBenchBoard
          orgId={orgId}
          snapshot={snapshot}
          participants={participants}
          transcripts={stream.state.runs}
          report={reportQuery.data ?? null}
          showTrialMeta={showTrialMeta}
          running={running}
          archived={(snapshot.bench.archivedAt ?? null) !== null}
          agentsById={agentsById}
          variantsById={variantsById}
          agentsPending={agentsQuery.isPending}
          variantsPending={variantsQuery.isPending}
          pending={pending}
          onAddColumn={() => setAddOpen(true)}
          onRun={handleRun}
          onCancel={handleCancelParticipant}
          onRemove={handleRemove}
          onSettings={handleOpenSettings}
          onDuplicate={(participantId) => void handleDuplicate(participantId)}
          onDuplicateAndCustomize={(participantId) => void handleDuplicate(participantId, true)}
          onPromote={setPromoteVariant}
          onSetWinner={handleSetWinner}
        />
      )}
      <EvalBenchDialogs
        orgId={orgId}
        snapshot={snapshot}
        running={running}
        addOpen={addOpen}
        promptOpen={promptOpen}
        resetOpen={resetOpen}
        deleteOpen={deleteOpen}
        promoteVariant={promoteVariant}
        onCloseAdd={() => setAddOpen(false)}
        onAdd={handleAdd}
        onClosePrompt={() => setPromptOpen(false)}
        onUpdateBench={handleUpdateBench}
        onCloseReset={() => setResetOpen(false)}
        onReset={handleReset}
        onCloseDelete={() => setDeleteOpen(false)}
        onDelete={handleDeleteEval}
        onClosePromote={() => setPromoteVariant(null)}
      />
    </>
  );
}
