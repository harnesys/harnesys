import type { FieldValue, OrgAddonDetail, TriggerInstanceView } from '@harnesys/contracts';
import { PLATFORM_TRIGGER_OWNER } from '@harnesys/contracts';
import { DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { Agent } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import { useThreadStore } from '@/entities/thread';
import type { AddonTriggerDescriptor } from '@/features/manage-addons/lib/view-sections';
import { setOrgAddonTriggerEnabled } from '@/shared/api/addons';
import { notificationChannelsQuery } from '@/shared/api/notifications';
import { SUBSCRIPTION_TRIGGER_ID } from '@/shared/api/subscriptions';
import { studioPath } from '@/shared/config/routes';
import { buildValidator } from '@/shared/descriptor-forms';
import { FieldGroup } from '@/shared/ui/field';
import { SettingsWarnBanner } from '@/shared/ui/settings-kit';
import type { AddonTriggerDialogResult, AddonTriggerDraft } from '../model/addon-trigger';
import { useAddonTriggerActions } from '../model/addon-trigger';
import { subscriptionNotifyReadiness } from '../model/subscription';
import { validateTriggerScripts } from '../model/trigger-scripts-validation';
import {
  agentModeItems,
  initialDraft,
  notifyBodyOf,
  scriptBodyOf,
  targetOf,
  threadBodyOf,
  triggerCanSave,
  workflowBodyOf,
  workflowDraftError,
} from './addon-trigger-draft';
import { AddonTriggerFooter } from './addon-trigger-footer';
import {
  TriggerHeader,
  TriggerInspectionBlocks,
  TriggerScriptsSection,
  TriggerSettingsSection,
  TriggerTargetSection,
} from './addon-trigger-form-sections';
import { InstructionsBlock, ModeBlock } from './trigger-standard-blocks';
import { resolveTriggerThread } from './trigger-target-field';

export function AddonTriggerForm({
  orgId,
  addonId,
  agents,
  automation,
  instance,
  descriptor,
  detail,
  onResolve,
}: {
  orgId: string;
  addonId: string;
  agents: Agent[];
  automation: ClientAutomation | null;
  instance: TriggerInstanceView | null;
  descriptor: AddonTriggerDescriptor;
  detail: OrgAddonDetail;
  onResolve?: (value?: AddonTriggerDialogResult) => void;
}) {
  const navigate = useNavigate();
  const target = targetOf(instance?.target);
  const [draft, setDraft] = useState<AddonTriggerDraft>(() =>
    initialDraft({ descriptor, automation, instance, agents, target }),
  );
  const [error, setError] = useState<string | null>(null);
  const supportsNotify =
    addonId === PLATFORM_TRIGGER_OWNER && descriptor.kind === SUBSCRIPTION_TRIGGER_ID;
  const notify = supportsNotify && draft.targetKind === 'notify';
  const scriptOnly = draft.targetKind === 'script';
  const workflowOnly = draft.targetKind === 'workflow';
  const standardScriptsAllowed = descriptor.standard?.scripts?.disabled !== true;
  const channels = useQuery({
    ...notificationChannelsQuery(orgId),
    enabled: supportsNotify,
  });
  const channelItems = channels.data?.items ?? [];
  const notifyReadiness = subscriptionNotifyReadiness(draft, channelItems);
  const fields = descriptor.configFields ?? [];
  const standard = descriptor.standard ?? {};
  const connection = descriptor.connection
    ? detail.connections.find((entry) => entry.connectionId === descriptor.connection)
    : undefined;
  const missingConnection = connection ? connection.accountIds.length === 0 : false;
  const validation = buildValidator(fields)(draft.config, {});
  const scriptsError = validateTriggerScripts(draft.scripts, scriptOnly);
  const workflowError = workflowOnly ? workflowDraftError(draft) : null;
  const instructionsMissing =
    !scriptOnly &&
    !workflowOnly &&
    standard.instructions?.required === true &&
    draft.instructions.trim().length === 0;
  const canSave = triggerCanSave({
    draft,
    notify,
    missingConnection,
    instructionsMissing,
    scriptsError,
    workflowError,
    validation,
    notifyReady: notifyReadiness.ready,
  });
  const actions = useAddonTriggerActions(orgId, addonId, automation);
  const archived = instance?.archivedAt != null || automation?.archivedAt != null;
  const update = <K extends keyof AddonTriggerDraft>(key: K, value: AddonTriggerDraft[K]) => {
    setDraft((current) => ({ ...current, [key]: value }));
  };
  const setConfig = (key: string, value: FieldValue) => {
    setDraft((current) => ({ ...current, config: { ...current.config, [key]: value } }));
  };
  const save = async () => {
    setError(null);
    try {
      if (notify) {
        await actions.save(notifyBodyOf(descriptor.kind, draft));
        onResolve?.({ deleted: false });
        return;
      }
      if (scriptOnly) {
        await actions.save(scriptBodyOf(descriptor.kind, draft));
        onResolve?.({ deleted: false });
        return;
      }
      if (workflowOnly) {
        await actions.save(workflowBodyOf(descriptor.kind, draft));
        onResolve?.({ deleted: false });
        return;
      }
      const threadId = await resolveTriggerThread({
        agentId: draft.agentId,
        threadId: draft.threadId,
        label: draft.label.trim(),
      });
      await actions.save(threadBodyOf(descriptor.kind, draft, threadId));
      if (draft.workspace !== null) {
        useThreadStore.getState().setWorkspaceRef(threadId, draft.workspace);
      }
      onResolve?.({ deleted: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const remove = async () => {
    setError(null);
    try {
      const deleted = await actions.remove();
      onResolve?.({ deleted });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const toggleStatus = async () => {
    if (!automation) {
      return;
    }
    setError(null);
    try {
      const next = !draft.enabled;
      await setOrgAddonTriggerEnabled(orgId, addonId, automation.id, next);
      update('enabled', next);
      await actions.invalidate();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const archive = async () => {
    setError(null);
    try {
      await actions.archive();
      onResolve?.({ deleted: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const restore = async () => {
    setError(null);
    try {
      await actions.restore();
      onResolve?.({ deleted: false });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };
  const modeItems = agentModeItems(agents, draft.agentId);
  return (
    <>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <FieldGroup>
          {archived ? (
            <SettingsWarnBanner title="Automation archived" testId="addon-trigger-archived">
              Restore it to edit or fire it again.
            </SettingsWarnBanner>
          ) : null}
          <TriggerHeader
            orgId={orgId}
            detail={detail}
            descriptor={descriptor}
            standard={standard}
            error={error}
            connectionLabel={connection?.label ?? descriptor.connection ?? 'required'}
            missingConnection={missingConnection}
            onOpenAddon={() => {
              onResolve?.();
              void navigate(studioPath.addon(orgId, addonId));
            }}
            draft={draft}
            agents={agents}
            hideAgent={notify || scriptOnly || workflowOnly}
            onLabel={(value) => update('label', value)}
            onAgent={(value) => {
              const agent = agents.find((entry) => entry.id === value);
              setDraft((current) => ({
                ...current,
                agentId: value,
                threadId: '',
                modeId: agent?.defaultModeId ?? DEFAULT_MODE_ID,
              }));
            }}
          />
          {standard.target?.disabled ? null : (
            <TriggerTargetSection
              orgId={orgId}
              draft={draft}
              supportsNotify={supportsNotify}
              supportsScript={standardScriptsAllowed}
              supportsWorkflow
              channels={channelItems}
              currentThreadId={target.threadId}
              setDraft={setDraft}
            />
          )}
          {standard.mode?.disabled || notify || scriptOnly || workflowOnly ? null : (
            <ModeBlock
              standard={standard}
              modeItems={modeItems}
              modeId={draft.modeId}
              onChange={(value) => update('modeId', value)}
            />
          )}
          {fields.length > 0 ? (
            <TriggerSettingsSection
              descriptor={descriptor}
              fields={fields}
              draft={draft}
              validation={validation}
              addon={{
                orgId,
                addonId,
                connections: detail.connections,
                agents: agents.map((agent) => ({ id: agent.id, name: agent.name })),
              }}
              onConfig={setConfig}
              onOnce={(value) => update('once', value)}
            />
          ) : null}
          {standard.instructions?.disabled || notify || scriptOnly || workflowOnly ? null : (
            <InstructionsBlock
              standard={standard}
              value={draft.instructions}
              onChange={(value) => update('instructions', value)}
            />
          )}
          <TriggerScriptsSection
            orgId={orgId}
            addonId={addonId}
            instanceId={automation?.id}
            standard={standard}
            notify={notify}
            workflow={workflowOnly}
            scriptOnly={scriptOnly}
            scripts={draft.scripts}
            onChange={(scripts) => update('scripts', scripts)}
          />
          <TriggerInspectionBlocks
            orgId={orgId}
            addonId={addonId}
            automation={automation}
            notify={notify}
            workflow={workflowOnly}
            scriptsError={notify || workflowOnly ? null : scriptsError}
            validation={validation}
          />
        </FieldGroup>
      </div>
      <AddonTriggerFooter
        automation={automation}
        installed={detail.installed}
        active={draft.enabled}
        archived={archived}
        canSave={canSave}
        onRemove={() => void remove()}
        onToggle={() => void toggleStatus()}
        onArchive={() => void archive()}
        onRestore={() => void restore()}
        onCancel={() => onResolve?.()}
        onSave={() => void save()}
      />
    </>
  );
}
