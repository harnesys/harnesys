import type {
  CreateWorkflowAmendmentBody,
  GetWorkflowRunResponse,
  RetryWorkflowRunBody,
  RetryWorkflowStepResponse,
  SaveAmendmentAsVersionResponse,
  WorkflowAmendment,
  WorkflowRun,
  WorkflowRunControlAction,
} from '@harnesys/contracts';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  controlWorkflowRun,
  createWorkflowAmendment,
  retryWorkflowRun,
  retryWorkflowStep,
  saveAmendmentAsVersion,
  workflowQueryKey,
  workflowRunQueryKey,
  workflowsQueryKey,
  workflowVersionsQueryKey,
} from '@/shared/api/workflows';
import { toast } from '@/shared/ui/toast';
import { buildSaveAsVersionBody } from '../model/run-amendment-version';
import {
  buildControlBody,
  buildRetryRunBody,
  buildStepRetryBody,
  classifyRunActionError,
} from '../model/run-controls';

export interface RunActionsOptions {
  orgId: string;
  runId: string;
  workflowId: string;
}

export interface RetryStepOptions {
  input?: unknown;
  idempotencyKey?: string;
  reason?: string;
}

export interface UseRunActionsResult {
  isPending: (key: string) => boolean;
  control: (action: WorkflowRunControlAction, reason?: string) => Promise<WorkflowRun | null>;
  retryRun: (body?: RetryWorkflowRunBody) => Promise<WorkflowRun | null>;
  retryStep: (
    pathKey: string,
    kind: 'retry' | 'restart' | 'retry-with-input',
    options?: RetryStepOptions,
  ) => Promise<RetryWorkflowStepResponse | null>;
  createAmendment: (body: CreateWorkflowAmendmentBody) => Promise<WorkflowAmendment | null>;
  saveAsVersion: (
    amendmentId: string,
    changeNote?: string,
  ) => Promise<SaveAmendmentAsVersionResponse | null>;
}

const CONTROL_TOASTS: Record<WorkflowRunControlAction, string> = {
  pause: 'Run paused',
  resume: 'Run resumed',
  'soft-stop': 'Stopping after current steps',
  stop: 'Run stopped',
  cancel: 'Run cancelled',
};

function stepRetryToastTitle(kind: 'retry' | 'restart' | 'retry-with-input'): string {
  if (kind === 'restart') {
    return 'Step restarted';
  }
  if (kind === 'retry-with-input') {
    return 'Step retried with new input';
  }
  return 'Step retry requested';
}

export function useRunActions(options: RunActionsOptions): UseRunActionsResult {
  const { orgId, runId, workflowId } = options;
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<Record<string, boolean>>({});

  const refreshRun = async (run: WorkflowRun): Promise<void> => {
    queryClient.setQueryData<GetWorkflowRunResponse>(workflowRunQueryKey(orgId, runId), (old) =>
      old === undefined ? old : { ...old, run },
    );
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: workflowRunQueryKey(orgId, runId) }),
      queryClient.invalidateQueries({ queryKey: ['workflow-runs', orgId] }),
    ]);
  };

  const runAction = async <T>(
    key: string,
    action: () => Promise<T>,
    onSuccess: (result: T) => Promise<void> | void,
  ): Promise<T | null> => {
    setPending((current) => ({ ...current, [key]: true }));
    try {
      const result = await action();
      await onSuccess(result);
      return result;
    } catch (error) {
      const info = classifyRunActionError(error);
      toast.add({ type: 'error', title: info.title, description: info.description });
      return null;
    } finally {
      setPending((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  };

  const isPending = (key: string): boolean => pending[key] === true;

  const control = (
    action: WorkflowRunControlAction,
    reason?: string,
  ): Promise<WorkflowRun | null> =>
    runAction(
      `control:${action}`,
      () => controlWorkflowRun(orgId, runId, buildControlBody(action, reason)),
      async (run) => {
        await refreshRun(run);
        toast.add({ title: CONTROL_TOASTS[action] });
      },
    );

  const retryRun = (body?: RetryWorkflowRunBody): Promise<WorkflowRun | null> =>
    runAction(
      'retry-run',
      () => retryWorkflowRun(orgId, runId, buildRetryRunBody(body)),
      async (run) => {
        await refreshRun(run);
        toast.add({ title: 'Run retry requested' });
      },
    );

  const retryStep = (
    pathKey: string,
    kind: 'retry' | 'restart' | 'retry-with-input',
    retryOptions?: RetryStepOptions,
  ): Promise<RetryWorkflowStepResponse | null> =>
    runAction(
      `step:${pathKey}`,
      () =>
        retryWorkflowStep(
          orgId,
          runId,
          pathKey,
          buildStepRetryBody(kind, {
            ...(retryOptions?.input === undefined ? {} : { input: retryOptions.input }),
            ...(retryOptions?.idempotencyKey === undefined
              ? {}
              : { idempotencyKey: retryOptions.idempotencyKey }),
            ...(retryOptions?.reason === undefined ? {} : { reason: retryOptions.reason }),
          }),
        ),
      async (result) => {
        await refreshRun(result.run);
        toast.add({ title: stepRetryToastTitle(kind) });
      },
    );

  const createAmendment = (body: CreateWorkflowAmendmentBody): Promise<WorkflowAmendment | null> =>
    runAction(
      'amendment',
      () => createWorkflowAmendment(orgId, runId, body),
      async (amendment) => {
        queryClient.setQueryData<GetWorkflowRunResponse>(
          workflowRunQueryKey(orgId, runId),
          (old) => {
            if (old === undefined) {
              return old;
            }
            const exists = old.amendments.some((entry) => entry.id === amendment.id);
            return {
              ...old,
              run: { ...old.run, currentAmendmentId: amendment.id },
              amendments: exists ? old.amendments : [...old.amendments, amendment],
            };
          },
        );
        await queryClient.invalidateQueries({ queryKey: workflowRunQueryKey(orgId, runId) });
        toast.add({ title: 'Amendment saved' });
      },
    );

  const saveAsVersion = (
    amendmentId: string,
    changeNote?: string,
  ): Promise<SaveAmendmentAsVersionResponse | null> =>
    runAction(
      'save-version',
      () => saveAmendmentAsVersion(orgId, runId, amendmentId, buildSaveAsVersionBody(changeNote)),
      async (response) => {
        await Promise.all([
          queryClient.invalidateQueries({ queryKey: workflowVersionsQueryKey(orgId, workflowId) }),
          queryClient.invalidateQueries({ queryKey: workflowQueryKey(orgId, workflowId) }),
          queryClient.invalidateQueries({ queryKey: workflowsQueryKey(orgId) }),
        ]);
        toast.add({
          title: 'Saved as new version',
          description:
            response.versionNumber !== undefined
              ? `Draft version ${response.versionNumber} · ${response.versionId.slice(0, 8)}…`
              : `Draft version ${response.versionId.slice(0, 8)}…`,
        });
      },
    );

  return { isPending, control, retryRun, retryStep, createAmendment, saveAsVersion };
}
