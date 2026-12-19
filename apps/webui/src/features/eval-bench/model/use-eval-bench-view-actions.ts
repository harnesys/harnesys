import type {
  EvalBenchSnapshot,
  EvalParticipantTarget,
  EvalParticipantView,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { useDeskStore } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { evalBenchQueryKey } from '@/shared/api/eval-bench';
import { evalBenchScoresQueryKey } from '@/shared/api/eval-lab';
import { evalBenchReportQueryKey, evalBenchTraceRootQueryKey } from '@/shared/api/eval-lab-report';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { useEvalInspectorStore } from './eval-inspector.store';
import { useDeleteEvalBench, useDuplicateEvalBench, useEvalBenchActions } from './use-eval-bench';

function notifyError(title: string, error: unknown): void {
  toast.add({
    title,
    description: error instanceof Error ? error.message : 'Request failed',
  });
}

export function useEvalBenchViewActions({
  orgId,
  benchId,
  snapshot,
  participants,
  streamReset,
}: {
  orgId: string;
  benchId: string;
  snapshot: EvalBenchSnapshot;
  participants: EvalParticipantView[];
  streamReset: () => void;
}) {
  const actions = useEvalBenchActions(orgId, benchId);
  const duplicateBench = useDuplicateEvalBench(orgId);
  const deleteBench = useDeleteEvalBench(orgId);
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [retryingFailed, setRetryingFailed] = useState(false);

  const pending = {
    runId: actions.runParticipant.isPending ? (actions.runParticipant.variables ?? null) : null,
    cancelId: actions.cancelParticipant.isPending
      ? (actions.cancelParticipant.variables ?? null)
      : null,
    removeId: actions.removeParticipant.isPending
      ? (actions.removeParticipant.variables ?? null)
      : null,
  };

  const handleOpenSettings = (participantId: string) => {
    useEvalInspectorStore.getState().openSettings(benchId, participantId);
    useDeskStore.getState().setInspectorOpen(true);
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

  const handleDuplicate = async (participantId: string, customize = false) => {
    const source = participants.find((participant) => participant.id === participantId);
    if (!source) {
      return;
    }
    const previousIds = new Set(participants.map((participant) => participant.id));
    try {
      const updated = await actions.addParticipant.mutateAsync(source.target);
      if (!customize) {
        return;
      }
      const added = updated.participants.find((participant) => !previousIds.has(participant.id));
      if (added) {
        handleOpenSettings(added.id);
      }
    } catch (error) {
      notifyError('Could not duplicate participant', error);
    }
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

  const handleCancelParticipant = (participantId: string) => {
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
      streamReset();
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

  const handleSetArchived = async (archived: boolean) => {
    try {
      await actions.setArchived.mutateAsync(archived);
    } catch (error) {
      notifyError(archived ? 'Could not archive eval' : 'Could not restore eval', error);
      throw error;
    }
  };

  const handleRunFailed = async (trialIds: readonly string[]) => {
    if (trialIds.length === 0 || retryingFailed) {
      return;
    }
    setRetryingFailed(true);
    try {
      for (const trialId of trialIds) {
        await actions.retryTrial.mutateAsync(trialId);
      }
    } catch (error) {
      notifyError('Could not run failed trials', error);
    } finally {
      setRetryingFailed(false);
    }
  };

  return {
    actions,
    pending,
    retryingFailed,
    starting: actions.startBench.isPending,
    rerunning: actions.rerunBench.isPending,
    cancelling: actions.cancelBench.isPending,
    verdictSaving: actions.setVerdict.isPending,
    archiving: actions.setArchived.isPending,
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
  };
}
