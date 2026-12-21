import type { WorkflowSpec } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { useNavigate } from 'react-router';
import { useIdeStore } from '@/features/ide';
import {
  applyWorkflowDefinitionMutation,
  applyWorkflowDeletedMutation,
} from '@/features/workflows/library';
import { deleteWorkflow, publishWorkflow, updateWorkflow } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { toast } from '@/shared/ui/toast';
import { definitionSpecKey } from './workflow-detail-helpers';

export interface EditorSpecState {
  spec: WorkflowSpec;
  key: string;
  dirty: boolean;
}

interface WorkflowDetailMutationArgs {
  orgId: string;
  workflowId: string;
  definitionName: string | undefined;
  spec: WorkflowSpec | null;
  draftContentHash: string | undefined;
  setEditorSpec: Dispatch<SetStateAction<EditorSpecState | null>>;
}

export function useWorkflowDetailMutations({
  orgId,
  workflowId,
  definitionName,
  spec,
  draftContentHash,
  setEditorSpec,
}: WorkflowDetailMutationArgs) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const saveMutation = useMutation({
    mutationFn: () => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      return updateWorkflow(orgId, workflowId, { spec });
    },
    onSuccess: (next) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, next, { action: 'updated' });
      setEditorSpec((current) =>
        current === null
          ? current
          : {
              spec: current.spec,
              key: definitionSpecKey(next, draftContentHash),
              dirty: false,
            },
      );
      toast.add({ title: 'Draft saved', type: 'success' });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not save draft',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const publishMutation = useMutation({
    mutationFn: (changeNote?: string) => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      return publishWorkflow(orgId, workflowId, {
        spec,
        ...(changeNote && changeNote.length > 0 ? { changeNote } : {}),
      });
    },
    onSuccess: (response) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, response.definition, {
        action: 'published',
        version: response.version,
      });
      setEditorSpec((current) =>
        current === null
          ? current
          : {
              spec: current.spec,
              key: definitionSpecKey(response.definition, draftContentHash),
              dirty: false,
            },
      );
      toast.add({
        title: `Published v${response.version.versionNumber}`,
        type: 'success',
      });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not publish workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const deleteMutation = useMutation({
    mutationFn: () => deleteWorkflow(orgId, workflowId),
    onSuccess: () => {
      useIdeStore.getState().closeByEntity(orgId, 'workflow', workflowId);
      applyWorkflowDeletedMutation(queryClient, orgId, workflowId);
      toast.add({ title: `Deleted ${definitionName ?? 'workflow'}`, type: 'success' });
      void navigate(studioPath.workflows(orgId));
    },
    onError: (error) => {
      toast.add({
        title: 'Could not delete workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  return { saveMutation, publishMutation, deleteMutation };
}
