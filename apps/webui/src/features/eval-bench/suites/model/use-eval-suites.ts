import type { EvalSuiteArtifact } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  type CreateEvalSuiteBody,
  type CreateEvalSuiteVersionBody,
  createEvalSuite,
  createEvalSuiteVersion,
  deleteEvalSuite,
  duplicateEvalSuite,
  evalSuiteQueryKey,
  evalSuitesRootQueryKey,
  type ForkEvalPresetBody,
  forkEvalPreset,
  importEvalSuite,
} from '@/shared/api/eval-lab';

export function useCreateEvalSuite(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEvalSuiteBody) => createEvalSuite(orgId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
    },
  });
}

export function useForkEvalPreset(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: ForkEvalPresetBody) => forkEvalPreset(orgId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
    },
  });
}

export function useDuplicateEvalSuite(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ suiteId, name }: { suiteId: string; name: string }) =>
      duplicateEvalSuite(orgId, suiteId, name),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
    },
  });
}

export function useImportEvalSuite(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (artifact: EvalSuiteArtifact) => importEvalSuite(orgId, artifact),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
    },
  });
}

export function useCreateEvalSuiteVersion(orgId: string, suiteId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (body: CreateEvalSuiteVersionBody) => createEvalSuiteVersion(orgId, suiteId, body),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
      void queryClient.invalidateQueries({ queryKey: evalSuiteQueryKey(orgId, suiteId) });
    },
  });
}

export function useDeleteEvalSuite(orgId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (suiteId: string) => deleteEvalSuite(orgId, suiteId),
    onSuccess: (_result, suiteId) => {
      queryClient.removeQueries({ queryKey: evalSuiteQueryKey(orgId, suiteId) });
      void queryClient.invalidateQueries({ queryKey: evalSuitesRootQueryKey(orgId) });
    },
  });
}
