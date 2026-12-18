import type {
  AgentPublic,
  EvalBenchSnapshot,
  EvalParticipantTarget,
  EvalVariantView,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useDeskStore } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { orgScopedAgentsQuery } from '@/shared/api';
import { evalBenchQueryKey } from '@/shared/api/eval-bench';
import { evalBenchScoresQueryKey, evalVariantsQuery } from '@/shared/api/eval-lab';
import {
  evalBenchReportQuery,
  evalBenchReportQueryKey,
  evalBenchTraceRootQueryKey,
} from '@/shared/api/eval-lab-report';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { isEvalLabExperiment } from '../model/eval-format';
import { useEvalInspectorStore } from '../model/eval-inspector.store';
import {
  useDeleteEvalBench,
  useDuplicateEvalBench,
  useEvalBenchActions,
} from '../model/use-eval-bench';
import { useEvalStream } from '../model/use-eval-stream';
import { EvalBenchBanners } from './eval-bench-banners';
import { EvalBenchBoard } from './eval-bench-board';
import { EvalBenchDialogs } from './eval-bench-dialogs';
import { EvalBenchHeader, type EvalBenchViewMode } from './eval-bench-header';
import { EvalResultsView } from './eval-results-view';

function notifyError(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : 'Request failed',
  });
}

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
  const actions = useEvalBenchActions(orgId, benchId);
  const duplicateBench = useDuplicateEvalBench(orgId);
  const deleteBench = useDeleteEvalBench(orgId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const stream = useEvalStream(orgId, benchId);
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const variantsQuery = useQuery({ ...evalVariantsQuery(orgId), enabled: Boolean(orgId) });
  const [view, setView] = useState<EvalBenchViewMode>('board');
  const [addOpen, setAddOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [renameOpen, setRenameOpen] = useState(false);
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
  const pending = {
    runId: actions.runParticipant.isPending ? (actions.runParticipant.variables ?? null) : null,
    cancelId: actions.cancelParticipant.isPending
      ? (actions.cancelParticipant.variables ?? null)
      : null,
    removeId: actions.removeParticipant.isPending
      ? (actions.removeParticipant.variables ?? null)
      : null,
  };

  const handleAdd = async (target: EvalParticipantTarget) => {
    try {
      await actions.addParticipant.mutateAsync(target);
    } catch (error) {
      notifyError('Could not add participant', error);
      throw error;
    }
  };

  const handleUpdateBench = async (input: { title?: string; prompt?: string }) => {
    try {
      await actions.updateBench.mutateAsync(input);
    } catch (error) {
      notifyError(
        input.prompt === undefined ? 'Could not rename eval' : 'Could not update eval',
        error,
      );
      throw error;
    }
  };

  const handleDuplicate = (participantId: string) => {
    const source = participants.find((participant) => participant.id === participantId);
    if (!source) {
      return;
    }
    actions.addParticipant.mutate(source.target, {
      onError: (error) => notifyError('Could not duplicate participant', error),
    });
  };

  const handleRemove = (participantId: string) => {
    const source = participants.find((participant) => participant.id === participantId);
    actions.removeParticipant.mutate(participantId, {
      onSuccess: () => {
        if (!source) {
          return;
        }
        toast.add({
          title: 'Participant removed',
          actionProps: {
            children: 'Undo',
            onClick: () => {
              actions.addParticipant.mutate(source.target, {
                onError: (error) => notifyError('Could not restore participant', error),
              });
            },
          },
        });
      },
      onError: (error) => notifyError('Could not remove participant', error),
    });
  };

  const handleRun = (participantId: string) => {
    actions.runParticipant.mutate(participantId, {
      onError: (error) => notifyError('Could not run participant', error),
    });
  };

  const handleCancelColumn = (participantId: string) => {
    actions.cancelParticipant.mutate(participantId, {
      onError: (error) => notifyError('Could not cancel participant', error),
    });
  };

  const handleStart = () => {
    actions.startBench.mutate(undefined, {
      onError: (error) => notifyError('Could not run eval', error),
    });
  };

  const handleRerun = () => {
    actions.rerunBench.mutate(undefined, {
      onError: (error) => notifyError('Could not run eval again', error),
    });
  };

  const handleCancelBench = () => {
    actions.cancelBench.mutate(undefined, {
      onError: (error) => notifyError('Could not cancel eval runs', error),
    });
  };

  const handleReset = async () => {
    try {
      await actions.resetBench.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchScoresQueryKey(orgId, benchId) });
      stream.reset();
    } catch (error) {
      notifyError('Could not clear runs', error);
      throw error;
    }
  };

  const handleVerdict = (body: SetEvalVerdictBody) => {
    actions.setVerdict.mutate(body, {
      onError: (error) => notifyError('Could not save verdict', error),
    });
  };

  const handleSetWinner = (participantId: string) => {
    actions.setVerdict.mutate(
      {
        outcome: 'winner',
        winnerParticipantId: participantId,
        notes: snapshot.verdict.notes,
      },
      {
        onError: (error) => notifyError('Could not set winner', error),
      },
    );
  };

  const handleOpenSettings = (participantId: string) => {
    useEvalInspectorStore.getState().openSettings(benchId, participantId);
    useDeskStore.getState().setInspectorOpen(true);
  };

  const handleDuplicateEval = () => {
    duplicateBench.mutate(benchId, {
      onSuccess: (created) => {
        void navigate(studioPath.eval(orgId, created.bench.id));
      },
      onError: (error) => notifyError('Could not duplicate eval', error),
    });
  };

  const handleDeleteEval = async () => {
    try {
      await deleteBench.mutateAsync(benchId);
      useIdeStore.getState().closeByEntity(orgId, 'eval', benchId);
      void navigate(studioPath.evals(orgId));
    } catch (error) {
      notifyError('Could not delete eval', error);
      throw error;
    }
  };

  return (
    <>
      <EvalBenchHeader
        snapshot={snapshot}
        view={view}
        onViewChange={setView}
        isFetching={isFetching}
        starting={actions.startBench.isPending}
        rerunning={actions.rerunBench.isPending}
        cancelling={actions.cancelBench.isPending}
        onRefresh={onRefresh}
        onStart={handleStart}
        onRerun={handleRerun}
        onCancel={handleCancelBench}
        onAddColumn={() => setAddOpen(true)}
        onRename={() => setRenameOpen(true)}
        onDuplicate={handleDuplicateEval}
        onEditPrompt={() => setPromptOpen(true)}
        onReset={() => setResetOpen(true)}
        onDelete={() => setDeleteOpen(true)}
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
          verdictSaving={actions.setVerdict.isPending}
          onSaveVerdict={handleVerdict}
          onCancelParticipant={handleCancelColumn}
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
          agentsById={agentsById}
          variantsById={variantsById}
          agentsPending={agentsQuery.isPending}
          variantsPending={variantsQuery.isPending}
          pending={pending}
          onAddColumn={() => setAddOpen(true)}
          onRun={handleRun}
          onCancel={handleCancelColumn}
          onRemove={handleRemove}
          onSettings={handleOpenSettings}
          onDuplicate={handleDuplicate}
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
        renameOpen={renameOpen}
        resetOpen={resetOpen}
        deleteOpen={deleteOpen}
        promoteVariant={promoteVariant}
        onCloseAdd={() => setAddOpen(false)}
        onAdd={handleAdd}
        onClosePrompt={() => setPromptOpen(false)}
        onCloseRename={() => setRenameOpen(false)}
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
