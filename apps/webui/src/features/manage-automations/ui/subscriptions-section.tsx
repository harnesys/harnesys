import { PLATFORM_TRIGGER_OWNER, type TriggerInstanceView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { topLevelAgents, useAgentStore } from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { archiveOrgAddonTrigger, restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import {
  archivedSubscriptionsQuery,
  SUBSCRIPTION_TRIGGER_ID,
  subscriptionsQuery,
} from '@/shared/api/subscriptions';
import { useOrgId } from '@/shared/config/location';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  RowListSkeleton,
  SettingsEmpty,
  SettingsErrorBanner,
  SettingsSection,
} from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import { subscriptionAutomationOf, subscriptionEventsSummary } from '../model/subscription';
import { useSubscriptionActions } from '../model/use-subscriptions';
import { openAddonTriggerConfigDialog } from './addon-trigger-config-dialog';

function targetSummary(instance: TriggerInstanceView, threadTitles: Map<string, string>): string {
  const target =
    instance.target !== null &&
    typeof instance.target === 'object' &&
    !Array.isArray(instance.target)
      ? (instance.target as Record<string, unknown>)
      : {};
  if (target.kind === 'notify') {
    return `Notify: ${typeof target.channel === 'string' ? target.channel : 'unknown'}`;
  }
  if (target.kind === 'script') {
    return 'Run scripts only';
  }
  if (target.kind === 'workflow') {
    return 'Run a workflow';
  }
  if (typeof target.threadId === 'string') {
    return threadTitles.get(target.threadId) ?? 'Wake thread';
  }
  return 'Wake thread';
}

function isNotifyTarget(instance: TriggerInstanceView): boolean {
  const target = instance.target as Record<string, unknown> | null;
  return target !== null && typeof target === 'object' && target.kind === 'notify';
}

/** Subscription instances are platform trigger rows with the `subscription` kind. */
function isSubscription(instance: TriggerInstanceView): boolean {
  return instance.triggerId === SUBSCRIPTION_TRIGGER_ID;
}

export function SubscriptionsSection() {
  const orgId = useOrgId() ?? '';
  const instances = useQuery(subscriptionsQuery(orgId));
  const actions = useSubscriptionActions(orgId);
  const [error, setError] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const archivedResult = useQuery({
    ...archivedSubscriptionsQuery(orgId),
    enabled: showArchived,
  });
  const threadTitles = new Map(
    useThreadStore((state) => state.items)
      .filter((thread) => thread.kind !== 'workflow')
      .map((thread) => [thread.id, thread.title]),
  );
  const rows = (instances.data?.items ?? []).filter(isSubscription);
  const archived = (archivedResult.data?.items ?? []).filter(isSubscription);
  const openEditor = (instance: TriggerInstanceView | null) => {
    void openAddonTriggerConfigDialog({
      orgId,
      addonId: PLATFORM_TRIGGER_OWNER,
      kind: SUBSCRIPTION_TRIGGER_ID,
      agents: topLevelAgents(useAgentStore.getState().inOrg(orgId)),
      automation: instance ? subscriptionAutomationOf(instance, orgId) : null,
    });
  };
  const toggle = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await actions.setEnabled(instance.instanceId, instance.status !== 'active');
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const remove = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await actions.remove(instance.instanceId);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const archive = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await archiveOrgAddonTrigger(orgId, PLATFORM_TRIGGER_OWNER, instance.instanceId);
      await actions.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const restore = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await restoreOrgAddonTrigger(orgId, PLATFORM_TRIGGER_OWNER, instance.instanceId);
      await actions.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <SettingsSection
      label="Subscriptions"
      count={rows.length}
      description="Wake a thread or send a notification when a catalog event matches."
      testId="subscriptions-section"
      actions={
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className="text-muted-foreground"
          onClick={() => openEditor(null)}
          data-testid="subscription-new"
        >
          <PlusIcon />
          New subscription
        </Button>
      }
    >
      {error ? <SettingsErrorBanner message={error} testId="subscriptions-error" /> : null}
      {instances.isPending ? <RowListSkeleton rows={2} testId="subscriptions-loading" /> : null}
      {!instances.isPending && rows.length === 0 ? (
        <SettingsEmpty
          title="No subscriptions yet"
          description="Create one to react to platform or add-on events."
          testId="subscriptions-empty"
        />
      ) : null}
      {rows.map((instance) => {
        const notify = isNotifyTarget(instance);
        return (
          <div
            key={instance.instanceId}
            className="flex min-w-0 items-center gap-2 rounded-md border px-3 py-2"
            data-testid={`subscription-row-${instance.instanceId}`}
          >
            <Switch
              checked={instance.status === 'active'}
              onCheckedChange={() => void toggle(instance)}
              aria-label={`Toggle ${instance.label}`}
              data-testid={`subscription-toggle-${instance.instanceId}`}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{instance.label}</span>
              {instance.warnings.length > 0 ? (
                <span className="truncate text-[11px] text-destructive">
                  {instance.warnings[0]}
                </span>
              ) : null}
            </span>
            <span className="hidden min-w-0 max-w-64 truncate font-mono text-[11px] text-muted-foreground md:block">
              {subscriptionEventsSummary(instance)}
            </span>
            {notify ? (
              <Badge variant="outline" className="shrink-0 text-[10px]">
                {targetSummary(instance, threadTitles)}
              </Badge>
            ) : (
              <span className="hidden shrink-0 text-[11px] text-muted-foreground sm:block">
                {targetSummary(instance, threadTitles)}
              </span>
            )}
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openEditor(instance)}
              data-testid={`subscription-edit-${instance.instanceId}`}
            >
              Edit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void archive(instance)}
              data-testid={`subscription-archive-${instance.instanceId}`}
            >
              Archive
            </Button>
          </div>
        );
      })}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start text-muted-foreground"
        onClick={() => setShowArchived((current) => !current)}
        data-testid="subscriptions-toggle-archived"
      >
        {showArchived ? 'Hide archived' : 'Show archived'}
      </Button>
      {showArchived
        ? archived.map((instance) => (
            <div
              key={instance.instanceId}
              className="flex min-w-0 items-center gap-2 rounded-md border border-dashed px-3 py-2 opacity-80"
              data-testid={`subscription-archived-${instance.instanceId}`}
            >
              <span className="min-w-0 flex-1 truncate text-sm">{instance.label}</span>
              <Badge variant="outline">Archived</Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void restore(instance)}
                data-testid={`subscription-restore-${instance.instanceId}`}
              >
                Restore
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => void remove(instance)}
                data-testid={`subscription-delete-${instance.instanceId}`}
              >
                Delete
              </Button>
            </div>
          ))
        : null}
    </SettingsSection>
  );
}
