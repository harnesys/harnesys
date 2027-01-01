import type { WorkflowDefinition } from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  ArchiveIcon,
  ArchiveRestoreIcon,
  CheckIcon,
  PlayIcon,
  SaveIcon,
  SendIcon,
  Settings2Icon,
  TriangleAlertIcon,
  WorkflowIcon,
} from 'lucide-react';
import { workflowVersionLabel } from '@/features/workflows/library';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { PageHeader, type PageHeaderAction, PageHeaderIcon } from '@/shared/ui/page-header';
import type { WorkflowSaveAction } from './workflow-detail-helpers';

export interface WorkflowDetailHeaderProps {
  definition: WorkflowDefinition;
  archived: boolean;
  dirty: boolean;
  errorCount: number;
  warningCount: number;
  saveAction: WorkflowSaveAction;
  savePending: boolean;
  publishPending: boolean;
  archivePending: boolean;
  restorePending: boolean;
  settingsActive?: boolean;
  onOpenValidation: () => void;
  onPublish: () => void;
  onSave: () => void;
  onRun: () => void;
  onOpenSettings: () => void;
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
  saveAction,
  savePending,
  publishPending,
  archivePending,
  restorePending,
  settingsActive = false,
  onOpenValidation,
  onPublish,
  onSave,
  onRun,
  onOpenSettings,
  onArchive,
  onRestore,
}: WorkflowDetailHeaderProps) {
  const saveLabel = saveButtonLabel(archived, savePending, saveAction);
  const publishLabel = publishButtonLabel(archived, publishPending);
  const saveMenuItem: PageHeaderAction =
    saveAction === 'publish'
      ? {
          id: 'publish',
          label: publishLabel,
          icon: <SendIcon aria-hidden="true" />,
          testId: 'workflow-publish-menu',
          section: 'primary',
          disabled: archived || publishPending,
          onClick: onPublish,
        }
      : {
          id: 'save',
          label: saveLabel,
          icon: <SaveIcon aria-hidden="true" />,
          testId: 'workflow-save-draft-menu',
          section: 'primary',
          disabled: archived || saveAction === 'saved' || savePending,
          onClick: onSave,
        };
  const runMenuItem: PageHeaderAction = {
    id: 'run',
    label: archived ? 'Restore this workflow to run' : 'Run',
    icon: <PlayIcon aria-hidden="true" />,
    testId: 'workflow-run-menu',
    section: archived ? 'secondary' : 'primary',
    disabled: archived,
    onClick: onRun,
  };
  const settingsMenuItem: PageHeaderAction = {
    id: 'settings',
    label: 'Settings',
    icon: <Settings2Icon aria-hidden="true" />,
    testId: 'workflow-settings-menu',
    section: 'secondary',
    selected: settingsActive,
    onClick: onOpenSettings,
  };
  return (
    <PageHeader
      icon={
        <PageHeaderIcon>
          <WorkflowIcon className="size-4" />
        </PageHeaderIcon>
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
              { ...saveMenuItem, section: 'secondary' },
              settingsMenuItem,
              runMenuItem,
            ]
          : [
              saveMenuItem,
              runMenuItem,
              settingsMenuItem,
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
