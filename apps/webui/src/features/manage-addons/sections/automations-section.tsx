import type { OrgAddonDetail, TriggerInstanceView } from '@harnesys/contracts';
import { automationTargetKindOf } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { topLevelAgents, useAgentStore } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import { openAddonTriggerConfigDialog } from '@/features/manage-automations/ui/addon-trigger-config-dialog';
import {
  archiveOrgAddonTrigger,
  orgAddonTriggersQuery,
  restoreOrgAddonTrigger,
} from '@/shared/api/addon-triggers';
import {
  deleteOrgAddonTrigger,
  orgAddonDetailQueryKey,
  setOrgAddonTriggerEnabled,
} from '@/shared/api/addons';
import { resolveL10n } from '@/shared/lib/l10n';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { RowItem, RowSection } from '@/shared/ui/capability-rows';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import type { SectionProps } from '../lib/section-props';
import type { AddonTriggerDescriptor } from '../lib/view-sections';
import { triggerDescriptorsFromDetail } from '../lib/view-sections';

export function AutomationsSection({ orgId, detail, section }: SectionProps) {
  const descriptors = triggerDescriptorsFromDetail(detail);
  const onlyTriggers = Array.isArray(section.triggers) ? (section.triggers as string[]) : undefined;
  const visible = onlyTriggers
    ? descriptors.filter((descriptor) => onlyTriggers.includes(descriptor.kind))
    : descriptors;
  if (visible.length === 0) {
    return null;
  }
  return (
    <RowSection
      label="Automations"
      count={visible.length}
      actions={<NewTriggerButton orgId={orgId} detail={detail} descriptors={visible} />}
    >
      <TriggerList orgId={orgId} addonId={detail.addonId} />
    </RowSection>
  );
}

function TriggerList({ orgId, addonId }: { orgId: string; addonId: string }) {
  const queryClient = useQueryClient();
  const result = useQuery(orgAddonTriggersQuery(orgId, addonId));
  const instances = result.data?.items ?? [];
  const [showArchived, setShowArchived] = useState(false);
  const archivedResult = useQuery({
    ...orgAddonTriggersQuery(orgId, addonId, true),
    enabled: showArchived,
  });
  const archived = archivedResult.data?.items ?? [];
  const [error, setError] = useState<string | null>(null);
  const invalidate = () =>
    queryClient.invalidateQueries({
      queryKey: orgAddonDetailQueryKey(orgId, addonId),
    });

  const toggle = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      const nextActive = instance.status !== 'active';
      await setOrgAddonTriggerEnabled(orgId, addonId, instance.instanceId, nextActive);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await deleteOrgAddonTrigger(orgId, addonId, instance.instanceId);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const archive = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await archiveOrgAddonTrigger(orgId, addonId, instance.instanceId);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const restore = async (instance: TriggerInstanceView) => {
    setError(null);
    try {
      await restoreOrgAddonTrigger(orgId, addonId, instance.instanceId);
      await invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const openEditor = (instance: TriggerInstanceView) => {
    void openAddonTriggerConfigDialog({
      orgId,
      addonId,
      kind: `${addonId}.${instance.triggerId}`,
      agents: topLevelAgents(useAgentStore.getState().inOrg(orgId)),
      automation: automationFromInstance(instance, orgId, addonId),
    });
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      {error ? <SettingsErrorBanner message={error} testId="addon-triggers-error" /> : null}
      {instances.length === 0 ? (
        <RowItem title="No trigger instances" description="Create one with New trigger." />
      ) : (
        instances.map((instance) => (
          <div
            key={instance.instanceId}
            className="flex min-w-0 items-center gap-2 rounded-md border px-3 py-2"
            data-testid={`addon-trigger-${instance.instanceId}`}
          >
            <Switch
              checked={instance.status === 'active'}
              onCheckedChange={() => void toggle(instance)}
              aria-label={`Toggle ${instance.label}`}
            />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm">{instance.label}</span>
              {instance.warnings.length > 0 ? (
                <span className="truncate text-[11px] text-destructive">
                  {instance.warnings[0]}
                </span>
              ) : null}
            </span>
            <Badge variant="outline">{instance.triggerId}</Badge>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => openEditor(instance)}
              data-testid={`addon-trigger-edit-${instance.instanceId}`}
            >
              Edit
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => void archive(instance)}
              data-testid={`addon-trigger-archive-${instance.instanceId}`}
            >
              Archive
            </Button>
          </div>
        ))
      )}
      <Button
        type="button"
        variant="ghost"
        size="sm"
        className="self-start text-muted-foreground"
        onClick={() => setShowArchived((current) => !current)}
        data-testid="addon-triggers-toggle-archived"
      >
        {showArchived ? 'Hide archived' : 'Show archived'}
      </Button>
      {showArchived
        ? archived.map((instance) => (
            <div
              key={instance.instanceId}
              className="flex min-w-0 items-center gap-2 rounded-md border border-dashed px-3 py-2 opacity-80"
              data-testid={`addon-trigger-archived-${instance.instanceId}`}
            >
              <span className="min-w-0 flex-1 truncate text-sm">{instance.label}</span>
              <Badge variant="outline">Archived</Badge>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void restore(instance)}
                data-testid={`addon-trigger-restore-${instance.instanceId}`}
              >
                Restore
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="text-destructive hover:text-destructive"
                onClick={() => void remove(instance)}
                data-testid={`addon-trigger-delete-${instance.instanceId}`}
              >
                Delete
              </Button>
            </div>
          ))
        : null}
    </div>
  );
}

function NewTriggerButton({
  orgId,
  detail,
  descriptors,
}: {
  orgId: string;
  detail: OrgAddonDetail;
  descriptors: AddonTriggerDescriptor[];
}) {
  const open = (kind: string) => {
    void openAddonTriggerConfigDialog({
      orgId,
      addonId: detail.addonId,
      kind: `${detail.addonId}.${kind}`,
      agents: topLevelAgents(useAgentStore.getState().inOrg(orgId)),
      automation: null,
    });
  };
  if (descriptors.length === 1) {
    return (
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={() => open(descriptors[0].kind)}
        data-testid="addon-trigger-new"
        className="text-muted-foreground"
      >
        <PlusIcon />
        New trigger
      </Button>
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button type="button" variant="outline" size="sm" data-testid="addon-trigger-new" />
        }
      >
        New trigger
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {descriptors.map((descriptor) => (
          <DropdownMenuItem key={descriptor.kind} onClick={() => open(descriptor.kind)}>
            {resolveL10n(descriptor.title, 'en')}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function automationFromInstance(
  instance: TriggerInstanceView,
  orgId: string,
  addonId: string,
): ClientAutomation {
  const target =
    instance.target !== null &&
    typeof instance.target === 'object' &&
    !Array.isArray(instance.target)
      ? (instance.target as Record<string, unknown>)
      : {};
  return {
    id: instance.instanceId,
    projectId: orgId,
    integrationId: addonId,
    kind: instance.triggerId,
    source: 'addon',
    label: instance.label,
    description: '',
    status: instance.status === 'active' ? 'active' : 'paused',
    running: false,
    threadId: typeof target.threadId === 'string' ? target.threadId : null,
    targetAgentId: typeof target.agentId === 'string' ? target.agentId : null,
    targetKind: automationTargetKindOf(target.kind),
    channel: typeof target.channel === 'string' ? target.channel : null,
    connection: { required: false, connected: true },
    meta: {},
    availableAt: null,
    archivedAt: instance.archivedAt,
    updatedAt: instance.updatedAt,
  };
}
