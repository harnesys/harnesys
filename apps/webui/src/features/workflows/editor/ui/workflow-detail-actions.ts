import type { WorkflowDefinition, WorkflowSpec, WorkflowVersion } from '@harnesys/contracts';
import type { QueryClient } from '@tanstack/react-query';
import { useIdeStore } from '@/features/ide';
import { applyWorkflowRunUpdate, openWorkflowTemplateDialog } from '@/features/workflows/library';
import { exportWorkflow } from '@/shared/api/workflows';
import { studioPath } from '@/shared/config/routes';
import { downloadJson } from '@/shared/lib/download-json';
import { alert } from '@/shared/services/overlay';
import { toast } from '@/shared/ui/toast';
import { mergeVersionFallback } from './workflow-detail-helpers';
import { openWorkflowPublishDialog, type WorkflowPublishData } from './workflow-publish-dialog';
import { openWorkflowRunDialog } from './workflow-run-dialog';

export interface WorkflowDetailActionsInput {
  orgId: string;
  workflowId: string;
  definition: WorkflowDefinition;
  spec: WorkflowSpec;
  versions: readonly WorkflowVersion[];
  dirty: boolean;
  archived: boolean;
  hasUnpublishedDraft: boolean;
  errorCount: number;
  queryClient: QueryClient;
  navigate: (to: string, options?: { state?: unknown }) => void;
  onPublish: (changeNote: string) => void;
  onArchive: () => void;
}

export function createWorkflowDetailActions({
  orgId,
  workflowId,
  definition,
  spec,
  versions,
  dirty,
  archived,
  hasUnpublishedDraft,
  errorCount,
  queryClient,
  navigate,
  onPublish,
  onArchive,
}: WorkflowDetailActionsInput) {
  const runWorkflow = () => {
    void openWorkflowRunDialog({
      orgId,
      definition,
      hasUnsavedChanges: dirty,
      hasUnpublishedDraft,
      versions: versions.length > 0 ? versions : mergeVersionFallback(definition),
    }).then((run) => {
      if (!run) {
        return;
      }
      applyWorkflowRunUpdate(queryClient, orgId, run);
      useIdeStore.getState().openWorkflow(orgId, workflowId, { runId: run.id });
      void navigate(studioPath.workflowRun(orgId, workflowId, run.id), {
        state: { from: 'workflow-runs' },
      });
    });
  };
  const publish = () => {
    if (archived) {
      toast.add({
        title: 'Restore this workflow before publishing',
        description: 'Archived workflows are read-only until restored.',
        type: 'warning',
      });
      return;
    }
    if (errorCount > 0) {
      toast.add({
        title: 'Fix validation errors before publishing',
        description: `${errorCount} error${errorCount === 1 ? '' : 's'} in the current graph.`,
        type: 'error',
      });
      return;
    }
    const publishData: WorkflowPublishData = { definition, versions };
    void openWorkflowPublishDialog(publishData).then((changeNote) => {
      if (changeNote !== null) {
        onPublish(changeNote);
      }
    });
  };
  const exportCurrent = () => {
    if (dirty) {
      toast.add({
        title: 'Save the draft before exporting',
        description: 'Exports use the saved workflow versions.',
        type: 'warning',
      });
      return;
    }
    void exportWorkflow(orgId, workflowId)
      .then((document) => {
        downloadJson(`${definition.slug}.workflow.json`, document);
        toast.add({ title: 'Workflow exported', type: 'success' });
      })
      .catch((error: unknown) => {
        toast.add({
          title: 'Export failed',
          description: error instanceof Error ? error.message : 'try again',
          type: 'error',
        });
      });
  };
  const saveTemplate = () => {
    void openWorkflowTemplateDialog(orgId, spec, definition.name, dirty).then((template) => {
      if (template) {
        toast.add({ title: `Template "${template.name}" saved`, type: 'success' });
      }
    });
  };
  const archiveCurrent = async () => {
    const confirmed = await alert.confirm({
      title: `Archive ${definition.name}?`,
      description:
        'The workflow is archived and cannot start new runs. Existing runs and version history are kept. You can restore it later from this page or the library with Show archived.',
      confirmText: 'Archive workflow',
      variant: 'destructive',
      testId: 'workflow-delete-dialog',
    });
    if (confirmed) {
      onArchive();
    }
  };
  return { runWorkflow, publish, exportCurrent, saveTemplate, archiveCurrent };
}
