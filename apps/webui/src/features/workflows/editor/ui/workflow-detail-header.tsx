import type { WorkflowDefinition } from '@harnesys/contracts';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  PlayIcon,
  SaveIcon,
  SendIcon,
  WorkflowIcon,
} from 'lucide-react';
import { workflowVersionLabel } from '@/features/workflows/library';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { type DetailTab, detailTabOf, type WorkflowSaveAction } from './workflow-detail-helpers';

export interface WorkflowDetailHeaderProps {
  definition: WorkflowDefinition;
  archived: boolean;
  dirty: boolean;
  errorCount: number;
  tab: DetailTab;
  saveAction: WorkflowSaveAction;
  savePending: boolean;
  publishPending: boolean;
  archivePending: boolean;
  restorePending: boolean;
  onTabChange: (tab: DetailTab) => void;
  onPublish: () => void;
  onSave: () => void;
  onRun: () => void;
  onArchive: () => void;
  onRestore: () => void;
}

function saveButtonLabel(
  archived: boolean,
  savePending: boolean,
  saveAction: WorkflowSaveAction,
): string {
  if (archived) {
    return 'Restore this workflow to edit';
  }
  if (savePending) {
    return 'Saving…';
  }
  if (saveAction === 'saved') {
    return 'No unpublished changes';
  }
  return 'Save draft';
}

function publishButtonLabel(archived: boolean, publishPending: boolean): string {
  if (archived) {
    return 'Restore this workflow to publish';
  }
  return publishPending ? 'Publishing…' : 'Publish';
}

function DetailBadge({ archived, dirty }: { archived: boolean; dirty: boolean }) {
  if (archived) {
    return (
      <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
        archived
      </span>
    );
  }
  if (!dirty) {
    return null;
  }
  return (
    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-600 dark:text-amber-400">
      unsaved
    </span>
  );
}

export function WorkflowDetailHeader({
  definition,
  archived,
  dirty,
  errorCount,
  tab,
  saveAction,
  savePending,
  publishPending,
  archivePending,
  restorePending,
  onTabChange,
  onPublish,
  onSave,
  onRun,
  onArchive,
  onRestore,
}: WorkflowDetailHeaderProps) {
  const saveLabel = saveButtonLabel(archived, savePending, saveAction);
  const publishLabel = publishButtonLabel(archived, publishPending);
  return (
    <PageHeader
      icon={
        <PageHeaderIcon>
          <WorkflowIcon className="size-4" />
        </PageHeaderIcon>
      }
      title={definition.name}
      subtitle={`${definition.slug} · ${workflowVersionLabel(definition)} · ${errorCount} error${errorCount === 1 ? '' : 's'}`}
      badge={<DetailBadge archived={archived} dirty={dirty} />}
      segments={[
        {
          id: 'workflow-detail-view',
          ariaLabel: 'Workflow view',
          value: tab,
          onChange: (value) => onTabChange(detailTabOf(value)),
          options: [
            { value: 'graph', label: 'Graph', testId: 'workflow-tab-graph' },
            { value: 'runs', label: 'Runs', testId: 'workflow-tab-runs' },
            { value: 'settings', label: 'Settings', testId: 'workflow-tab-settings' },
          ],
        },
      ]}
      actions={
        <>
          {saveAction === 'publish' ? (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={publishLabel}
              aria-label={publishLabel}
              data-testid="workflow-publish"
              className="text-muted-foreground"
              disabled={archived || publishPending}
              onClick={onPublish}
            >
              <SendIcon />
            </Button>
          ) : (
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={saveLabel}
              aria-label={saveLabel}
              data-testid="workflow-save-draft"
              className="text-muted-foreground"
              disabled={archived || saveAction === 'saved' || savePending}
              onClick={onSave}
            >
              <SaveIcon />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            title={archived ? 'Restore this workflow to run' : 'Run'}
            aria-label={archived ? 'Restore this workflow to run' : 'Run'}
            data-testid="workflow-run"
            className="text-muted-foreground"
            disabled={archived}
            onClick={onRun}
          >
            <PlayIcon />
          </Button>
        </>
      }
      menu={
        archived
          ? [
              {
                id: 'restore',
                label: restorePending ? 'Restoring…' : 'Restore',
                icon: <ArchiveRestoreIcon />,
                testId: 'workflow-restore',
                section: 'primary',
                disabled: restorePending,
                onClick: onRestore,
              },
            ]
          : [
              {
                id: 'archive',
                label: 'Archive',
                icon: <ArchiveIcon />,
                testId: 'workflow-delete',
                section: 'danger',
                variant: 'destructive',
                disabled: archivePending,
                onClick: onArchive,
              },
            ]
      }
    />
  );
}
