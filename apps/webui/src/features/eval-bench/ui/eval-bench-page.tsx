import type {
  AgentPublic,
  EvalBenchSnapshot,
  EvalParticipantTarget,
  EvalVariantView,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { FlaskConicalIcon, PlusIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { useDeskStore } from '@/features/desk';
import { orgScopedAgentsQuery } from '@/shared/api';
import { evalBenchesQueryKey, evalBenchQuery, evalBenchQueryKey } from '@/shared/api/eval-bench';
import { evalBenchScoresQueryKey, evalVariantsQuery } from '@/shared/api/eval-lab';
import { evalBenchReportQueryKey, evalBenchTraceRootQueryKey } from '@/shared/api/eval-lab-report';
import { Button } from '@/shared/ui/button';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/shared/ui/empty';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { EvalPromoteDialog } from '../lab/ui/eval-promote-dialog';
import { isEvalLabExperiment } from '../model/eval-format';
import { useEvalInspectorStore } from '../model/eval-inspector.store';
import { useEvalBenchActions } from '../model/use-eval-bench';
import { useEvalStream } from '../model/use-eval-stream';
import { EvalAddColumnDialog } from './eval-add-column-dialog';
import { EvalBenchHeader } from './eval-bench-header';
import { BenchLoadError } from './eval-bench-load-error';
import { EvalBoardColumn } from './eval-board-column';
import { EvalPromptDialog } from './eval-prompt-dialog';
import { EvalResetDialog } from './eval-reset-dialog';
import { EvalResultsDialog } from './eval-results-dialog';

function notifyError(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : 'Request failed',
  });
}

export function EvalBenchSurface({ orgId, benchId }: { orgId: string; benchId: string }) {
  return <EvalBenchLoader orgId={orgId} benchId={benchId} />;
}

function EvalBenchLoader({ orgId, benchId }: { orgId: string; benchId: string }) {
  const benchQuery = useQuery(evalBenchQuery(orgId, benchId));
  const snapshot = benchQuery.data;
  let content: ReactNode;
  if (snapshot) {
    content = (
      <EvalBenchView
        key={benchId}
        orgId={orgId}
        benchId={benchId}
        snapshot={snapshot}
        isFetching={benchQuery.isFetching}
        refreshError={benchQuery.isError ? benchQuery.error : null}
        onRefresh={() => void benchQuery.refetch()}
      />
    );
  } else if (benchQuery.isError) {
    content = (
      <BenchLoadError
        orgId={orgId}
        error={benchQuery.error}
        onRetry={() => void benchQuery.refetch()}
      />
    );
  } else {
    content = (
      <div className="flex flex-1 items-center justify-center text-muted-foreground">
        <Spinner className="size-5" />
      </div>
    );
  }
  return content;
}

function EvalBenchView({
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
  const queryClient = useQueryClient();
  const stream = useEvalStream(orgId, benchId);
  const agentsQuery = useQuery({ ...orgScopedAgentsQuery(orgId), enabled: Boolean(orgId) });
  const variantsQuery = useQuery({ ...evalVariantsQuery(orgId), enabled: Boolean(orgId) });
  const [addOpen, setAddOpen] = useState(false);
  const [resultsOpen, setResultsOpen] = useState(false);
  const [promptOpen, setPromptOpen] = useState(false);
  const [resetOpen, setResetOpen] = useState(false);
  const [promoteVariant, setPromoteVariant] = useState<EvalVariantView | null>(null);
  const participants = [...snapshot.participants].sort(
    (left, right) => left.position - right.position,
  );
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
      toast.add({ title: 'Column added' });
    } catch (error) {
      notifyError('Could not add column', error);
      throw error;
    }
  };

  const handleUpdateBench = async (input: { title?: string; prompt?: string }) => {
    try {
      await actions.updateBench.mutateAsync(input);
      toast.add({ title: 'Test updated' });
    } catch (error) {
      notifyError('Could not update test', error);
      throw error;
    }
  };

  const handleDuplicate = (participantId: string) => {
    const source = participants.find((participant) => participant.id === participantId);
    if (!source) {
      return;
    }
    actions.addParticipant.mutate(source.target, {
      onSuccess: () => toast.add({ title: 'Column duplicated' }),
      onError: (error) => notifyError('Could not duplicate column', error),
    });
  };

  const handleRemove = (participantId: string) => {
    actions.removeParticipant.mutate(participantId, {
      onSuccess: () => toast.add({ title: 'Column removed' }),
      onError: (error) => notifyError('Could not remove column', error),
    });
  };

  const handleRun = (participantId: string) => {
    actions.runParticipant.mutate(participantId, {
      onSuccess: () => toast.add({ title: 'Column run started' }),
      onError: (error) => notifyError('Could not run column', error),
    });
  };

  const handleCancelColumn = (participantId: string) => {
    actions.cancelParticipant.mutate(participantId, {
      onSuccess: () => toast.add({ title: 'Column cancelled' }),
      onError: (error) => notifyError('Could not cancel column', error),
    });
  };

  const handleStart = () => {
    actions.startBench.mutate(undefined, {
      onSuccess: () => toast.add({ title: 'Test started' }),
      onError: (error) => notifyError('Could not start test', error),
    });
  };

  const handleCancelBench = () => {
    actions.cancelBench.mutate(undefined, {
      onSuccess: () => toast.add({ title: 'Test cancelled' }),
      onError: (error) => notifyError('Could not cancel test', error),
    });
  };

  const handleReset = async () => {
    try {
      await actions.resetBench.mutateAsync();
      await queryClient.invalidateQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
      await queryClient.invalidateQueries({ queryKey: evalBenchScoresQueryKey(orgId, benchId) });
      stream.reset();
      toast.add({
        title: 'Test reset',
        description: 'Run history cleared. Test is back in Draft.',
      });
    } catch (error) {
      notifyError('Could not reset test', error);
      throw error;
    }
  };

  const handleVerdict = (body: SetEvalVerdictBody) => {
    actions.setVerdict.mutate(body, {
      onSuccess: () => toast.add({ title: 'Verdict saved' }),
      onError: (error) => notifyError('Could not save verdict', error),
    });
  };
  const handleOpenSettings = (participantId: string) => {
    useEvalInspectorStore.getState().openSettings(benchId, participantId);
    useDeskStore.getState().setInspectorOpen(true);
  };
  const handleOpenVerdict = () => {
    useEvalInspectorStore.getState().openVerdict(benchId);
    useDeskStore.getState().setInspectorOpen(true);
  };

  return (
    <>
      <EvalBenchHeader
        snapshot={snapshot}
        isFetching={isFetching}
        starting={actions.startBench.isPending}
        cancelling={actions.cancelBench.isPending}
        onRefresh={onRefresh}
        onStart={handleStart}
        onCancel={handleCancelBench}
        onAddColumn={() => setAddOpen(true)}
        onResults={() => setResultsOpen(true)}
        onVerdict={handleOpenVerdict}
        onEditPrompt={() => setPromptOpen(true)}
        onReset={() => setResetOpen(true)}
      />
      {refreshError ? (
        <div className="flex shrink-0 items-center gap-2 border-b bg-destructive/5 px-4 py-1.5 text-destructive text-xs">
          <span className="min-w-0 flex-1 truncate">
            Could not refresh snapshot: {refreshError.message}
          </span>
          <Button variant="outline" size="xs" onClick={onRefresh}>
            Retry
          </Button>
        </div>
      ) : null}
      {stream.protocolError ? (
        <div
          className="shrink-0 border-b bg-status-warn/10 px-4 py-1.5 text-status-warn text-xs"
          data-testid="eval-stream-protocol-error"
          role="status"
        >
          Live updates received an invalid frame — resynced from the server snapshot.
        </div>
      ) : null}
      {stream.status === 'error' ? (
        <div
          className="shrink-0 border-b bg-status-warn/10 px-4 py-1.5 text-status-warn text-xs"
          data-testid="eval-stream-error"
        >
          Live updates disconnected — reconnecting… The snapshot stays available.
        </div>
      ) : null}
      {participants.length === 0 ? (
        <div className="flex min-h-0 flex-1 items-center justify-center p-6">
          <Empty className="max-w-md border">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <FlaskConicalIcon />
              </EmptyMedia>
              <EmptyTitle>No columns yet</EmptyTitle>
              <EmptyDescription>
                {running
                  ? 'This test has no columns.'
                  : 'Add an org agent or an external runner as the first column.'}
              </EmptyDescription>
            </EmptyHeader>
            {!running ? (
              <EmptyContent>
                <Button variant="outline" size="sm" onClick={() => setAddOpen(true)}>
                  <PlusIcon />
                  Add column
                </Button>
              </EmptyContent>
            ) : null}
          </Empty>
        </div>
      ) : (
        <div
          className="flex min-h-0 min-w-0 flex-1 gap-4 overflow-x-auto p-3"
          data-testid="eval-board"
        >
          {participants.map((participant) => {
            const target = participant.target;
            const agent = target.kind === 'agent' ? (agentsById.get(target.agentId) ?? null) : null;
            const variant =
              target.kind === 'variant' ? (variantsById.get(target.variantId) ?? null) : null;
            const baseAgent =
              variant?.sourceAgentId !== null && variant?.sourceAgentId !== undefined
                ? (agentsById.get(variant.sourceAgentId) ?? null)
                : null;
            return (
              <EvalBoardColumn
                key={participant.id}
                orgId={orgId}
                participant={participant}
                transcript={
                  participant.latestRun ? stream.state.runs[participant.latestRun.id] : undefined
                }
                benchStatus={snapshot.bench.status}
                showTrialMeta={showTrialMeta}
                agent={agent}
                variant={variant}
                baseAgent={baseAgent}
                agentsPending={agentsQuery.isPending}
                variantsPending={variantsQuery.isPending}
                pendingRun={pending.runId === participant.id}
                pendingCancel={pending.cancelId === participant.id}
                pendingRemove={pending.removeId === participant.id}
                onRun={handleRun}
                onCancel={handleCancelColumn}
                onRemove={handleRemove}
                onSettings={handleOpenSettings}
                onDuplicate={handleDuplicate}
                onPromote={setPromoteVariant}
              />
            );
          })}
        </div>
      )}
      {resetOpen ? (
        <EvalResetDialog
          benchTitle={snapshot.bench.title}
          onClose={() => setResetOpen(false)}
          onConfirm={handleReset}
        />
      ) : null}
      {promptOpen ? (
        <EvalPromptDialog
          bench={snapshot.bench}
          onClose={() => setPromptOpen(false)}
          onSave={handleUpdateBench}
        />
      ) : null}
      {addOpen && !running ? (
        <EvalAddColumnDialog orgId={orgId} onClose={() => setAddOpen(false)} onAdd={handleAdd} />
      ) : null}
      {promoteVariant ? (
        <EvalPromoteDialog
          key={promoteVariant.id}
          orgId={orgId}
          variant={promoteVariant}
          onClose={() => setPromoteVariant(null)}
        />
      ) : null}
      {resultsOpen ? (
        <EvalResultsDialog
          orgId={orgId}
          benchId={benchId}
          snapshot={snapshot}
          verdictSaving={actions.setVerdict.isPending}
          onSaveVerdict={handleVerdict}
          onCancelParticipant={handleCancelColumn}
          onClose={() => setResultsOpen(false)}
        />
      ) : null}
    </>
  );
}
