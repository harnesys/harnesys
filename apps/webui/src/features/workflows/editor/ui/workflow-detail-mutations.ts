import type { WorkflowSpec } from '@harnesys/contracts';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { Dispatch, SetStateAction } from 'react';
import { applyWorkflowDefinitionMutation } from '@/features/workflows/library';
import {
  archiveWorkflow,
  publishWorkflow,
  unarchiveWorkflow,
  updateWorkflow,
} from '@/shared/api/workflows';
import { toast } from '@/shared/ui/toast';
import { reconcileEditorSpecAfterMutation } from './workflow-detail-helpers';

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
  const queryClient = useQueryClient();
  const saveMutation = useMutation({
    mutationFn: async () => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      const submittedSpec = spec;
      const definition = await updateWorkflow(orgId, workflowId, { spec: submittedSpec });
      return { definition, submittedSpec };
    },
    onSuccess: ({ definition, submittedSpec }) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, { action: 'updated' });
      setEditorSpec((current) =>
        reconcileEditorSpecAfterMutation(current, submittedSpec, definition, draftContentHash),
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
    mutationFn: async (changeNote?: string) => {
      if (spec === null) {
        throw new Error('Workflow spec is not loaded');
      }
      const submittedSpec = spec;
      const response = await publishWorkflow(orgId, workflowId, {
        spec: submittedSpec,
        ...(changeNote && changeNote.length > 0 ? { changeNote } : {}),
      });
      return { response, submittedSpec };
    },
    onSuccess: ({ response, submittedSpec }) => {
      applyWorkflowDefinitionMutation(queryClient, orgId, response.definition, {
        action: 'published',
        version: response.version,
      });
      setEditorSpec((current) =>
        reconcileEditorSpecAfterMutation(
          current,
          submittedSpec,
          response.definition,
          draftContentHash,
        ),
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
  const archiveMutation = useMutation({
    mutationFn: () => archiveWorkflow(orgId, workflowId),
    onSuccess: (response) => {
      const definition = response.definition;
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, { action: 'archived' });
      toast.add({
        title: `Archived ${definition.name || definitionName || 'workflow'}`,
        type: 'success',
      });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not archive workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  const restoreMutation = useMutation({
    mutationFn: () => unarchiveWorkflow(orgId, workflowId),
    onSuccess: (response) => {
      const definition = response.definition;
      applyWorkflowDefinitionMutation(queryClient, orgId, definition, { action: 'restored' });
      toast.add({
        title: `Restored ${definition.name || definitionName || 'workflow'}`,
        type: 'success',
      });
    },
    onError: (error) => {
      toast.add({
        title: 'Could not restore workflow',
        description: error instanceof Error ? error.message : 'try again',
        type: 'error',
      });
    },
  });
  return { saveMutation, publishMutation, archiveMutation, restoreMutation };
}
