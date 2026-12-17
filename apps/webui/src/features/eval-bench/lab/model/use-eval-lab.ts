import type {
  CreateEvalExperimentBody,
  CreateEvalVariantBody,
  PromoteEvalVariantBody,
  RecordHumanEvalScoreBody,
} from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { orgScopedAgentsQueryKey } from '@/shared/api/agents';
import {
  evalBenchesQueryKey,
  evalBenchQueryKey,
  evalResultQueryKey,
} from '@/shared/api/eval-bench';
import {
  createEvalVariant,
  createLabExperiment,
  deleteEvalVariant,
  evalBenchScoresQueryKey,
  evalVariantDiffQueryKey,
  evalVariantQueryKey,
  evalVariantsRootQueryKey,
  gradeEvalTrial,
  promoteEvalVariant,
  recordHumanEvalScore,
  runEvalTrial,
} from '@/shared/api/eval-lab';
import { evalBenchReportQueryKey, evalBenchTraceRootQueryKey } from '@/shared/api/eval-lab-report';

export function useCreateEvalVariant(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEvalVariantBody) => createEvalVariant(orgId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalVariantsRootQueryKey(orgId) });
    },
  });
}

export function useDeleteEvalVariant(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variantId: string) => deleteEvalVariant(orgId, variantId),
    onSuccess: (_result, variantId) => {
      queryClient.removeQueries({ queryKey: evalVariantQueryKey(orgId, variantId) });
      queryClient.removeQueries({ queryKey: evalVariantDiffQueryKey(orgId, variantId) });
      void queryClient.invalidateQueries({ queryKey: evalVariantsRootQueryKey(orgId) });
    },
  });
}

export function usePromoteEvalVariant(orgId: string, variantId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: PromoteEvalVariantBody) => promoteEvalVariant(orgId, variantId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalVariantsRootQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: orgScopedAgentsQueryKey });
    },
  });
}

export function useCreateLabExperiment(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEvalExperimentBody) => createLabExperiment(orgId, body),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(evalBenchQueryKey(orgId, snapshot.bench.id), snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    },
    onError: () => {
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
    },
  });
}

export function useRetryEvalTrial(orgId: string, benchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (trialId: string) => runEvalTrial(orgId, benchId, trialId),
    onSuccess: (snapshot) => {
      queryClient.setQueryData(evalBenchQueryKey(orgId, benchId), snapshot);
      void queryClient.invalidateQueries({ queryKey: evalBenchesQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
    },
  });
}

export function useGradeEvalTrial(orgId: string, benchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (trialId: string) => gradeEvalTrial(orgId, benchId, trialId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalBenchScoresQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalResultQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
    },
  });
}

export function useRecordHumanEvalScore(orgId: string, benchId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { trialId: string; body: RecordHumanEvalScoreBody }) =>
      recordHumanEvalScore(orgId, benchId, input.trialId, input.body),
    onSuccess: (response) => {
      queryClient.setQueryData(evalBenchScoresQueryKey(orgId, benchId), response);
      void queryClient.invalidateQueries({ queryKey: evalResultQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchReportQueryKey(orgId, benchId) });
      void queryClient.invalidateQueries({ queryKey: evalBenchTraceRootQueryKey(orgId, benchId) });
    },
  });
}
