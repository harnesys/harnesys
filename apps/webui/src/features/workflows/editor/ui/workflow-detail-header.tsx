import type { WorkflowDefinition } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  ArrowLeftIcon,
  CheckIcon,
  PlayIcon,
  SaveIcon,
  SendIcon,
  TriangleAlertIcon,
  WorkflowIcon,
} from 'lucide-react';
import { workflowVersionLabel } from '@/features/workflows/library';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { type DetailTab, detailTabOf, type WorkflowSaveAction } from './workflow-detail-helpers';

export interface WorkflowDetailHeaderProps {
  definition: WorkflowDefinition;
  archived: boolean;
  dirty: boolean;
  errorCount: number;
  warningCount: number;
  tab: DetailTab;
  saveAction: WorkflowSaveAction;
  savePending: boolean;
  publishPending: boolean;
  archivePending: boolean;
  restorePending: boolean;
  onBack: () => void;
  onTabChange: (tab: DetailTab) => void;
  onOpenValidation: () => void;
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

function ValidationStatusButton({
  errorCount,
  warningCount,
  onOpenValidation,
}: {
  errorCount: number;
  warningCount: number;
  onOpenValidation: () => void;
}) {
  const hasErrors = errorCount > 0;
  const hasWarnings = warningCount > 0;
  let label = 'Valid';
  let toneClass = 'bg-status-ok/10 text-status-ok';
  let Icon = CheckIcon;
  if (hasErrors) {
    label = `${errorCount} error${errorCount === 1 ? '' : 's'}`;
    toneClass = 'bg-destructive/10 text-destructive';
    Icon = AlertTriangleIcon;
  } else if (hasWarnings) {
    label = `${warningCount} warning${warningCount === 1 ? '' : 's'}`;
    toneClass = 'bg-amber-500/10 text-amber-700 dark:text-amber-300';
    Icon = TriangleAlertIcon;
  }
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-4 shrink-0 items-center gap-1 rounded px-1.5 text-[10px] transition-colors hover:bg-accent',
        toneClass,
      )}
      title="Open validation overview"
      data-testid="workflow-validation-status"
      onClick={onOpenValidation}
    >
      <Icon aria-hidden="true" className="size-2.5" />
      {label}
    </button>
  );
}

export function WorkflowDetailHeader({
  definition,
  archived,
  dirty,
  errorCount,
  warningCount,
  tab,
  saveAction,
  savePending,
  publishPending,
  archivePending,
  restorePending,
  onBack,
  onTabChange,
  onOpenValidation,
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
      titlePrefix={
        <button
          type="button"
          className="inline-flex size-5 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title="Back to workflows"
          aria-label="Back to workflows"
          data-testid="workflow-back-to-library"
          onClick={onBack}
        >
          <ArrowLeftIcon aria-hidden="true" className="size-4" />
        </button>
      }
      title={definition.name}
      subtitleRow={
        <div
          className="flex h-4 min-w-0 items-center gap-1.5"
          data-testid="workflow-header-subtitle"
        >
          <span className="min-w-0 truncate text-[11px] text-muted-foreground leading-4">
            {definition.slug} · {workflowVersionLabel(definition)}
          </span>
          <ValidationStatusButton
            errorCount={errorCount}
            warningCount={warningCount}
            onOpenValidation={onOpenValidation}
          />
        </div>
      }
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
