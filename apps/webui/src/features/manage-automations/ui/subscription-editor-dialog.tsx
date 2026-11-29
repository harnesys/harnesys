import type { TriggerInstanceView } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { PauseIcon, PlayIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Agent } from '@/entities/agent';
import { useThreadStore } from '@/entities/thread';
import { notificationChannelsQuery } from '@/shared/api/notifications';
import { subscriptionsQuery } from '@/shared/api/subscriptions';
import { studioPath } from '@/shared/config/routes';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { RowListSkeleton, SettingsErrorBanner } from '@/shared/ui/settings-kit';
import type { SubscriptionDraft } from '../model/subscription';
import {
  buildFiltersJson,
  draftFromInstance,
  emptySubscriptionDraft,
  subscriptionBodyOf,
  subscriptionNotifyReadiness,
  subscriptionRowsError,
} from '../model/subscription';
import { useSubscriptionActions } from '../model/use-subscriptions';
import { EventPickerField } from './event-picker-field';
import { SubscriptionFiltersField } from './subscription-filters-field';
import { SubscriptionTargetField } from './subscription-target-field';
import { TriggerFiresList } from './trigger-fires';
import { resolveTriggerThread } from './trigger-target-field';

export interface SubscriptionEditorData {
  orgId: string;
  agents: Agent[];
  /** Existing platform trigger instance id to edit; `null` creates a new one. */
  instanceId: string | null;
}

export interface SubscriptionEditorResult {
  deleted: boolean;
}

export function openSubscriptionEditorDialog(
  data: SubscriptionEditorData,
): Promise<SubscriptionEditorResult | null> {
  return dialog.open(SubscriptionEditorDialog, {
    title: data.instanceId ? 'Edit subscription' : 'New subscription',
    description: 'Wake a thread or send a notification when a catalog event matches.',
    className: 'sm:max-w-2xl',
    testId: 'subscription-editor',
    data,
  });
}

export function SubscriptionEditorDialog({
  data,
  onResolve,
}: DialogComponentProps<SubscriptionEditorResult, SubscriptionEditorData>) {
  const instances = useQuery(subscriptionsQuery(data?.orgId ?? ''));
  if (!data) {
    return null;
  }
  const editing = data.instanceId !== null;
  if (editing && instances.isPending) {
    return <RowListSkeleton rows={3} testId="subscription-editor-loading" />;
  }
  const instance = editing
    ? (instances.data?.items.find((entry) => entry.instanceId === data.instanceId) ?? null)
    : null;
  return (
    <SubscriptionEditorForm
      orgId={data.orgId}
      agents={data.agents}
      instance={instance}
      onResolve={onResolve}
    />
  );
}

function SubscriptionEditorForm({
  orgId,
  agents,
  instance,
  onResolve,
}: {
  orgId: string;
  agents: Agent[];
  instance: TriggerInstanceView | null;
  onResolve?: (value?: SubscriptionEditorResult) => void;
}) {
  const navigate = useNavigate();
  const channels = useQuery(notificationChannelsQuery(orgId));
  const [draft, setDraft] = useState<SubscriptionDraft>(() =>
    instance ? draftFromInstance(instance, agents) : emptySubscriptionDraft(agents),
  );
  const [error, setError] = useState<string | null>(null);
  const actions = useSubscriptionActions(orgId);
  const update = (patch: Partial<SubscriptionDraft>) => {
    setDraft((current) => ({ ...current, ...patch }));
  };
  const filters = buildFiltersJson(draft);
  const rowsError = subscriptionRowsError(draft);
  const notifyReady =
    draft.targetKind !== 'notify' ||
    subscriptionNotifyReadiness(draft, channels.data?.items ?? []).ready;
  const canSave =
    draft.label.trim().length > 0 &&
    draft.events.length > 0 &&
    filters.error === null &&
    rowsError === null &&
    notifyReady &&
    (draft.targetKind === 'notify' || draft.agentId.length > 0);
  const openAddon = (addonId: string) => {
    onResolve?.({ deleted: false });
    void navigate(studioPath.addon(orgId, addonId));
  };
  const save = async () => {
    setError(null);
    try {
      const threadId =
        draft.targetKind === 'thread'
          ? await resolveTriggerThread({
              agentId: draft.agentId,
              threadId: draft.threadId,
              label: draft.label.trim(),
            })
          : '';
      const result = subscriptionBodyOf(draft, threadId);
      if (result.body === null || result.error !== null) {
        setError(result.error ?? 'Invalid subscription.');
        return;
      }
      if (instance) {
        await actions.patch(instance.instanceId, result.body);
      } else {
        await actions.create(result.body);
      }
      if (draft.targetKind === 'thread' && draft.workspace !== null) {
        useThreadStore.getState().setWorkspaceRef(threadId, draft.workspace);
      }
      onResolve?.({ deleted: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const remove = async () => {
    setError(null);
    if (!instance) {
      return;
    }
    try {
      await actions.remove(instance.instanceId);
      onResolve?.({ deleted: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const toggleStatus = async () => {
    setError(null);
    if (!instance) {
      update({ enabled: !draft.enabled });
      return;
    }
    try {
      const next = !draft.enabled;
      await actions.setEnabled(instance.instanceId, next);
      update({ enabled: next });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <FieldGroup>
          {error ? <SettingsErrorBanner message={error} testId="subscription-error" /> : null}
          <Field>
            <FieldLabel htmlFor="subscription-label">Name</FieldLabel>
            <Input
              id="subscription-label"
              value={draft.label}
              placeholder="Issue updates to on-call"
              aria-invalid={draft.label.trim().length === 0 || undefined}
              onChange={(event) => update({ label: event.target.value })}
              data-testid="subscription-label"
            />
          </Field>
          <EventPickerField
            orgId={orgId}
            value={draft.events}
            onChange={(events) => update({ events })}
            onOpenAddon={openAddon}
          />
          <SubscriptionFiltersField
            rows={draft.filterRows}
            raw={draft.rawFilters}
            rawMode={draft.useRawFilters}
            rawError={filters.error}
            onRows={(filterRows) => update({ filterRows })}
            onRaw={(rawFilters) => update({ rawFilters })}
            onRawMode={(useRawFilters) => update({ useRawFilters })}
          />
          {rowsError === null ? null : <p className="text-destructive text-xs">{rowsError}</p>}
          <SubscriptionTargetField orgId={orgId} agents={agents} draft={draft} onChange={update} />
          {instance ? (
            <TriggerFiresList
              orgId={orgId}
              addonId={instance.addonId}
              instanceId={instance.instanceId}
            />
          ) : null}
        </FieldGroup>
      </div>
      <DialogFooter>
        {instance ? (
          <Button
            type="button"
            variant="ghost"
            className="mr-auto text-destructive hover:text-destructive"
            onClick={() => void remove()}
            data-testid="subscription-delete"
          >
            Delete
          </Button>
        ) : null}
        {instance ? (
          <Button
            type="button"
            variant="outline"
            onClick={() => void toggleStatus()}
            data-testid="subscription-toggle-status"
          >
            {draft.enabled ? <PauseIcon /> : <PlayIcon />}
            {draft.enabled ? 'Pause' : 'Resume'}
          </Button>
        ) : null}
        <Button type="button" variant="outline" onClick={() => onResolve?.({ deleted: false })}>
          Cancel
        </Button>
        <Button
          type="button"
          onClick={() => void save()}
          disabled={!canSave}
          data-testid="subscription-save"
        >
          {instance ? 'Save' : 'Create subscription'}
        </Button>
      </DialogFooter>
    </>
  );
}
