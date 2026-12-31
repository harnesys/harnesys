import { useIsFetching, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArchiveIcon,
  ArchiveRestoreIcon,
  CogIcon,
  MessageSquareIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  SearchXIcon,
} from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import {
  type AutomationStatus,
  automationStatusLabel,
  type ClientAutomation,
} from '@/entities/automation';
import { deskAutomationsQueryKey, useAgentsInProjects } from '@/features/desk';
import { archiveOrgAddonTrigger, restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import { orgAddonDetailQueryKey, setOrgAddonTriggerEnabled } from '@/shared/api/addons';
import { archivedAutomationsQueryKey, automationKindsQuery } from '@/shared/api/automations';
import { useStudioNavigation } from '@/shared/config/navigation';
import { studioPath } from '@/shared/config/routes';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { ContentGuardShield } from '@/shared/ui/content-guard-shield';
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from '@/shared/ui/empty';
import { IconRef } from '@/shared/ui/icon';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { useAutomationById } from '../model/use-automation-by-id';
import { useAutomationConfig } from '../model/use-automation-config';
import { TriggerFiresHistory } from './trigger-fires';
import { TriggerScriptRunsHistory } from './trigger-script-runs';

function statusTone(status: AutomationStatus): string {
  if (status === 'active') {
    return 'border-live/30 bg-live/10 text-live';
  }
  if (status === 'failed') {
    return 'border-destructive/30 bg-destructive/10 text-destructive';
  }
  return 'border-border bg-muted text-muted-foreground';
}

function targetNoteOf(automation: ClientAutomation): string | null {
  switch (automation.targetKind) {
    case 'notify':
      return `Notify: ${automation.channel ?? 'unknown'}`;
    case 'script':
      return 'Script';
    case 'workflow':
      return 'Workflow';
    default:
      return null;
  }
}

function notFoundDescription(error: Error | null): string {
  if (error === null) {
    return 'This automation no longer exists or was removed.';
  }
  return error instanceof Error ? error.message : 'Request failed';
}

function AutomationNotFound({
  error,
  onRetry,
  onBack,
}: {
  error: Error | null;
  onRetry: () => void;
  onBack: () => void;
}) {
  return (
    <div className="flex flex-1 items-center justify-center p-6" data-testid="ide-automation">
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <SearchXIcon aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle>{error ? 'Could not load automation' : 'Automation not found'}</EmptyTitle>
          <EmptyDescription>{notFoundDescription(error)}</EmptyDescription>
        </EmptyHeader>
        <div className="flex items-center gap-2">
          {error ? (
            <Button variant="outline" size="sm" onClick={onRetry}>
              Retry
            </Button>
          ) : null}
          <Button variant="outline" size="sm" onClick={onBack}>
            Back to desk
          </Button>
        </div>
      </Empty>
    </div>
  );
}

export function AutomationSurface({
  orgId,
  automationId,
}: {
  orgId: string;
  automationId: string;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { automation, isLoading, error, retry } = useAutomationById(orgId, automationId);
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const agents = useAgentsInProjects(orgId ? [orgId] : []);
  const configure = useAutomationConfig();
  const { openThread } = useStudioNavigation();
  const [toggling, setToggling] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const refreshing =
    useIsFetching({
      queryKey: automation
        ? orgAddonDetailQueryKey(orgId, automation.integrationId)
        : ['__automation_none__'],
    }) > 0;

  if (isLoading) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (!automation) {
    return (
      <AutomationNotFound
        error={error}
        onRetry={retry}
        onBack={() => void navigate(studioPath.desk(orgId))}
      />
    );
  }

  const kind = kinds.data?.find(
    (item) =>
      `${item.integrationId}:${item.kind}` === `${automation.integrationId}:${automation.kind}`,
  );
  const kindLabel = kind?.label ?? automation.kind;
  const archived = automation.archivedAt !== null;
  const active = automation.status !== 'paused';
  const targetNote = targetNoteOf(automation);
  const subtitle = targetNote ? `${kindLabel} · ${targetNote}` : kindLabel;
  const toggleStatus = async () => {
    if (toggling || archived) {
      return;
    }
    setToggling(true);
    try {
      await setOrgAddonTriggerEnabled(orgId, automation.integrationId, automation.id, !active);
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: orgAddonDetailQueryKey(orgId, automation.integrationId),
        }),
        queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
      ]);
    } catch (error) {
      toast.add({
        title: active ? 'Could not pause automation' : 'Could not resume automation',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    } finally {
      setToggling(false);
    }
  };
  const toggleArchive = async () => {
    if (archiving) {
      return;
    }
    setArchiving(true);
    try {
      if (archived) {
        await restoreOrgAddonTrigger(orgId, automation.integrationId, automation.id);
      } else {
        await archiveOrgAddonTrigger(orgId, automation.integrationId, automation.id);
      }
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: orgAddonDetailQueryKey(orgId, automation.integrationId),
        }),
        queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
      ]);
    } catch (error) {
      toast.add({
        title: archived ? 'Could not restore automation' : 'Could not archive automation',
        description: error instanceof Error ? error.message : 'Request failed',
      });
    } finally {
      setArchiving(false);
    }
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-automation">
      <PageHeader
        icon={
          <PageHeaderIcon
            className={cn('relative', entityColorTintClass(kind?.color || null))}
            style={entityColorTintStyle(kind?.color || null)}
          >
            <IconRef icon={kind?.icon ?? 'zap'} className="size-4" />
            <ContentGuardShield
              orgId={orgId}
              target={{ kind: 'trigger', triggerId: automation.id }}
              className="absolute -right-1 -bottom-1"
            />
          </PageHeaderIcon>
        }
        title={automation.label}
        badge={
          <span className="flex shrink-0 items-center gap-1.5">
            <Badge
              variant="outline"
              className={cn('font-medium', statusTone(automation.status))}
              data-testid="automation-page-status"
            >
              {automationStatusLabel(automation.status)}
            </Badge>
            {archived ? (
              <Badge variant="outline" className="text-muted-foreground">
                Archived
              </Badge>
            ) : null}
          </span>
        }
        subtitle={subtitle}
        actions={
          <>
            {automation.threadId ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                title="Open thread"
                aria-label="Open thread"
                data-testid="automation-page-open-thread"
                className="text-muted-foreground"
                onClick={() => openThread(automation.projectId, automation.threadId ?? '')}
              >
                <MessageSquareIcon />
              </Button>
            ) : null}
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={active ? 'Pause' : 'Resume'}
              aria-label={active ? 'Pause' : 'Resume'}
              data-testid="automation-page-toggle-status"
              className="text-muted-foreground"
              disabled={archived || toggling}
              onClick={() => void toggleStatus()}
            >
              {active ? <PauseIcon /> : <PlayIcon />}
            </Button>
          </>
        }
        menu={[
          {
            id: 'configure',
            label: 'Configure',
            icon: <CogIcon />,
            testId: 'automation-page-configure',
            section: 'primary',
            toolbar: 'button',
            variant: 'outline',
            onClick: () => {
              void configure({
                integrationId: automation.integrationId,
                kind: automation.kind,
                source: automation.source,
                scopeId: orgId,
                agents,
                automation,
              });
            },
          },
          {
            id: 'refresh',
            label: 'Refresh history',
            icon: <RefreshCwIcon className={refreshing ? 'animate-spin' : undefined} />,
            testId: 'automation-page-refresh',
            section: 'secondary',
            toolbar: 'icon',
            variant: 'outline',
            disabled: refreshing,
            onClick: () => {
              void queryClient.invalidateQueries({
                queryKey: orgAddonDetailQueryKey(orgId, automation.integrationId),
              });
            },
          },
          {
            id: archived ? 'restore' : 'archive',
            label: archived ? 'Restore automation' : 'Archive automation',
            icon: archived ? <ArchiveRestoreIcon /> : <ArchiveIcon />,
            testId: archived ? 'automation-page-restore' : 'automation-page-archive',
            section: archived ? 'secondary' : 'danger',
            disabled: archiving,
            onClick: () => void toggleArchive(),
          },
        ]}
      />
      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-4 py-3">
        <div className="mx-auto flex w-full max-w-3xl flex-col gap-6">
          <TriggerFiresHistory
            orgId={orgId}
            addonId={automation.integrationId}
            instanceId={automation.id}
            projectId={automation.projectId}
            threadId={automation.threadId}
            targetKind={automation.targetKind}
          />
          <TriggerScriptRunsHistory
            orgId={orgId}
            addonId={automation.integrationId}
            instanceId={automation.id}
          />
        </div>
      </div>
    </div>
  );
}
