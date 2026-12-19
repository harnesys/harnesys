import type {
  CreateEvalBenchBody,
  EvalBenchSnapshot,
  EvalParticipantTarget,
  SetEvalVerdictBody,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  addEvalParticipant,
  cancelEvalBench,
  cancelEvalParticipant,
  createEvalBench,
  deleteEvalBench,
  duplicateEvalBench,
  evalBenchesQueryKey,
  evalBenchQueryKey,
  patchEvalBench,
  patchEvalParticipant,
  removeEvalParticipant,
  rerunEvalBench,
  resetEvalBench,
  runEvalParticipant,
  setEvalBenchArchived,
  setEvalVerdict,
  startEvalBench,
} from '@/shared/api/eval-bench';
import { evalBenchScoresQueryKey, runEvalTrial } from '@/shared/api/eval-lab';
import { evalBenchReportQueryKey, evalBenchTraceRootQueryKey } from '@/shared/api/eval-lab-report';

export function useCreateEvalBench(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateEvalBenchBody) => createEvalBench(orgId, input),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(evalBenchQueryKey(orgId, snapshot.bench.id), snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    },
  });
}

export function useDeleteEvalBench(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (benchId: string) => deleteEvalBench(orgId, benchId),
    onSuccess: (_result, benchId) => {
      queryClient.removeQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    },
  });
}

export function useDuplicateEvalBench(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (benchId: string) => duplicateEvalBench(orgId, benchId),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(evalBenchQueryKey(orgId, snapshot.bench.id), snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    },
  });
}

export function useEvalBenchActions(orgId: string, benchId: string) {
  const queryClient = useQueryClient();
  const applySnapshot = (snapshot: EvalBenchSnapshot) => {
    queryClient.setQueryData(evalBenchQueryKey(orgId, benchId), snapshot);
    void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    void queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
    void queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
    void queryClient.invalidateQueries({ queryKey: evalBenchScoresQueryKey(orgId, benchId) });
  };

  const setArchived = useMutation({
    mutationFn: (archived: boolean) => setEvalBenchArchived(orgId, benchId, archived),
    onSuccess: applySnapshot,
  });
  const updateBench = useMutation({
    mutationFn: (input: { title?: string; prompt?: string }) =>
      patchEvalBench(orgId, benchId, input),
    onSuccess: (snapshot) => {
      applySnapshot(snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
    },
  });
  const addParticipant = useMutation({
    mutationFn: (target: EvalParticipantTarget) => addEvalParticipant(orgId, benchId, { target }),
    onSuccess: applySnapshot,
  });
  const removeParticipant = useMutation({
    mutationFn: (participantId: string) => removeEvalParticipant(orgId, benchId, participantId),
    onSuccess: applySnapshot,
  });
  const updateParticipant = useMutation({
    mutationFn: (input: { participantId: string; target: EvalParticipantTarget }) =>
      patchEvalParticipant(orgId, benchId, input.participantId, {
        target: input.target,
      }),
    onSuccess: applySnapshot,
  });
  const startBench = useMutation({
    mutationFn: () => startEvalBench(orgId, benchId),
    onSuccess: applySnapshot,
  });
  const rerunBench = useMutation({
    mutationFn: () => rerunEvalBench(orgId, benchId),
    onSuccess: applySnapshot,
  });
  const runParticipant = useMutation({
    mutationFn: (participantId: string) => runEvalParticipant(orgId, benchId, participantId),
    onSuccess: applySnapshot,
  });
  const retryTrial = useMutation({
    mutationFn: (trialId: string) => runEvalTrial(orgId, benchId, trialId),
    onSuccess: applySnapshot,
  });
  const cancelParticipant = useMutation({
    mutationFn: (participantId: string) => cancelEvalParticipant(orgId, benchId, participantId),
    onSuccess: applySnapshot,
  });
  const cancelBench = useMutation({
    mutationFn: () => cancelEvalBench(orgId, benchId),
    onSuccess: applySnapshot,
  });
  const resetBench = useMutation({
    mutationFn: () => resetEvalBench(orgId, benchId),
    onSuccess: (snapshot) => {
      applySnapshot(snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchQueryKey(orgId, benchId) });
    },
  });
  const setVerdict = useMutation({
    mutationFn: (body: SetEvalVerdictBody) => setEvalVerdict(orgId, benchId, body),
    onSuccess: applySnapshot,
  });

  return {
    setArchived,
    updateBench,
    addParticipant,
    removeParticipant,
    updateParticipant,
    startBench,
    rerunBench,
    runParticipant,
    retryTrial,
    cancelParticipant,
    cancelBench,
    resetBench,
    setVerdict,
  };
}
