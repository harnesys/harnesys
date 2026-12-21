import {
  type FieldSpec,
  type FieldValue,
  type OrgAddonDetail,
  TRIGGER_GATE_SCRIPT_TIMEOUT_MAX_S,
  type TriggerScripts,
  type WorkspaceRef,
} from '@harnesys/contracts';
import type { Agent } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import type {
  AddonTriggerDescriptor,
  TriggerStandardOverrides,
} from '@/features/manage-addons/lib/view-sections';
import type { NotificationChannelView } from '@/shared/api/notifications';
import type { AddonFormContext } from '@/shared/descriptor-forms';
import { FieldsRenderer } from '@/shared/descriptor-forms';
import { resolveL10n } from '@/shared/lib/l10n';
import { Badge } from '@/shared/ui/badge';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Switch } from '@/shared/ui/switch';
import type { AddonTriggerDraft, AddonTriggerTargetKind } from '../model/addon-trigger';
import { parseWorkflowArgs, scriptScriptsOf } from './addon-trigger-draft';
import {
  SubscriptionNotifyTargetFields,
  SubscriptionTargetKindSelect,
} from './subscription-target-field';
import { TriggerFiresList } from './trigger-fires';
import { TriggerScriptRunsList } from './trigger-script-runs';
import { TriggerScriptsField } from './trigger-scripts-field';
import { ConnectionMissingBanner, NameAgentBlock } from './trigger-standard-blocks';
import { ScriptTargetField, TriggerTargetField } from './trigger-target-field';
import { WorkflowTargetField } from './workflow-target-field';

export function TriggerHeader({
  orgId,
  detail,
  descriptor,
  standard,
  error,
  connectionLabel,
  missingConnection,
  onOpenAddon,
  draft,
  agents,
  hideAgent,
  onLabel,
  onAgent,
}: {
  orgId: string;
  detail: OrgAddonDetail;
  descriptor: AddonTriggerDescriptor;
  standard: TriggerStandardOverrides;
  error: string | null;
  connectionLabel: string;
  missingConnection: boolean;
  onOpenAddon: () => void;
  draft: AddonTriggerDraft;
  agents: Agent[];
  hideAgent: boolean;
  onLabel: (value: string) => void;
  onAgent: (value: string) => void;
}) {
  return (
    <>
      <div className="flex items-center gap-2">
        <Badge variant="outline">{detail.title}</Badge>
        <span className="text-muted-foreground text-xs">{resolveL10n(descriptor.title, 'en')}</span>
      </div>
      {error ? <SettingsErrorBanner message={error} testId="addon-trigger-error" /> : null}
      {missingConnection ? (
        <ConnectionMissingBanner label={connectionLabel} onOpen={onOpenAddon} />
      ) : null}
      {standard.name?.disabled ? null : (
        <NameAgentBlock
          orgId={orgId}
          standard={
            hideAgent ? { ...standard, agent: { ...standard.agent, disabled: true } } : standard
          }
          label={draft.label}
          agents={agents}
          agentId={draft.agentId}
          onLabel={onLabel}
          onAgent={onAgent}
        />
      )}
    </>
  );
}

function workspaceForScript(current: WorkspaceRef | null): WorkspaceRef | null {
  return current !== null && current.kind !== 'inherit' && current.kind !== 'thread'
    ? current
    : null;
}

function scriptsForThread(scripts: TriggerScripts): TriggerScripts {
  const { escalate: _escalate, ...rest } = scripts;
  if (rest.pre === undefined || rest.pre.script.timeoutS <= TRIGGER_GATE_SCRIPT_TIMEOUT_MAX_S) {
    return { ...rest, agent: 'always' };
  }
  return {
    ...rest,
    agent: 'always',
    pre: {
      ...rest.pre,
      script: { ...rest.pre.script, timeoutS: TRIGGER_GATE_SCRIPT_TIMEOUT_MAX_S },
    },
  };
}

export function TriggerTargetSection({
  orgId,
  draft,
  supportsNotify,
  supportsScript,
  supportsWorkflow,
  channels,
  currentThreadId,
  setDraft,
}: {
  orgId: string;
  draft: AddonTriggerDraft;
  supportsNotify: boolean;
  supportsScript: boolean;
  supportsWorkflow: boolean;
  channels: readonly NotificationChannelView[];
  currentThreadId: string | undefined;
  setDraft: (update: (current: AddonTriggerDraft) => AddonTriggerDraft) => void;
}) {
  const notify = supportsNotify && draft.targetKind === 'notify';
  const script = draft.targetKind === 'script';
  const workflow = supportsWorkflow && draft.targetKind === 'workflow';
  const changeTargetKind = (targetKind: AddonTriggerTargetKind): void => {
    setDraft((current) => {
      if (current.targetKind === targetKind) {
        return current;
      }
      if (targetKind === 'script') {
        return {
          ...current,
          targetKind,
          workspace: workspaceForScript(current.workspace),
          scripts: scriptScriptsOf(current.scripts),
        };
      }
      if (targetKind === 'notify' || targetKind === 'workflow') {
        return { ...current, targetKind };
      }
      return {
        ...current,
        targetKind,
        scripts:
          current.targetKind === 'script' ? scriptsForThread(current.scripts) : current.scripts,
      };
    });
  };
  let targetFields = (
    <TriggerTargetField
      orgId={orgId}
      agentId={draft.agentId}
      value={draft.threadId}
      onChange={(threadId) => setDraft((current) => ({ ...current, threadId }))}
      currentThreadId={currentThreadId}
      workspace={draft.workspace}
      onWorkspace={(ref) => setDraft((current) => ({ ...current, workspace: ref }))}
    />
  );
  if (notify) {
    targetFields = (
      <SubscriptionNotifyTargetFields
        orgId={orgId}
        channels={channels}
        channel={draft.channel}
        recipient={draft.recipient}
        onChannel={(channel) => setDraft((current) => ({ ...current, channel, recipient: {} }))}
        onRecipient={(key, value) =>
          setDraft((current) => ({
            ...current,
            recipient: { ...current.recipient, [key]: value },
          }))
        }
        onRecipientReplace={(recipient) => setDraft((current) => ({ ...current, recipient }))}
      />
    );
  } else if (script) {
    targetFields = (
      <ScriptTargetField
        orgId={orgId}
        workspace={draft.workspace}
        onWorkspace={(ref) => setDraft((current) => ({ ...current, workspace: ref }))}
      />
    );
  } else if (workflow) {
    targetFields = (
      <WorkflowTargetField
        orgId={orgId}
        workflowId={draft.workflowId}
        workflowVersion={draft.workflowVersion}
        args={draft.workflowArgs}
        error={draft.workflowId.trim() === '' ? null : parseWorkflowArgs(draft.workflowArgs).error}
        onWorkflow={(workflowId) =>
          setDraft((current) => ({ ...current, workflowId, workflowVersion: '' }))
        }
        onVersion={(workflowVersion) => setDraft((current) => ({ ...current, workflowVersion }))}
        onArgs={(workflowArgs) => setDraft((current) => ({ ...current, workflowArgs }))}
      />
    );
  }
  return (
    <>
      {supportsNotify || supportsScript || supportsWorkflow ? (
        <SubscriptionTargetKindSelect
          value={draft.targetKind}
          supportsNotify={supportsNotify}
          supportsScript={supportsScript}
          supportsWorkflow={supportsWorkflow}
          onChange={changeTargetKind}
        />
      ) : null}
      {targetFields}
    </>
  );
}

export function TriggerSettingsSection({
  descriptor,
  fields,
  draft,
  validation,
  addon,
  onConfig,
  onOnce,
}: {
  descriptor: AddonTriggerDescriptor;
  fields: FieldSpec[];
  draft: AddonTriggerDraft;
  validation: Record<string, string>;
  addon: AddonFormContext;
  onConfig: (key: string, value: FieldValue) => void;
  onOnce: (value: boolean) => void;
}) {
  return (
    <div className="flex flex-col gap-3 border-border/40 border-t pt-3">
      <p className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {resolveL10n(descriptor.title, 'en')} settings
      </p>
      <div className="flex items-center gap-2 text-sm">
        <Switch
          checked={draft.once}
          onCheckedChange={onOnce}
          data-testid="addon-trigger-once"
          aria-label="Fire once"
        />
        <span>Fire once</span>
        <span className="text-muted-foreground text-xs">archive after the first accepted fire</span>
      </div>
      <FieldsRenderer
        fields={fields}
        values={draft.config}
        errors={validation}
        addon={addon}
        onChange={onConfig}
      />
    </div>
  );
}

export function TriggerScriptsSection({
  orgId,
  addonId,
  instanceId,
  standard,
  notify,
  workflow,
  scriptOnly,
  scripts,
  onChange,
}: {
  orgId: string;
  addonId: string;
  instanceId: string | undefined;
  standard: TriggerStandardOverrides;
  notify: boolean;
  workflow: boolean;
  scriptOnly: boolean;
  scripts: TriggerScripts;
  onChange: (scripts: TriggerScripts) => void;
}) {
  if (standard.scripts?.disabled === true) {
    return null;
  }
  if (notify) {
    return (
      <p className="text-muted-foreground text-xs" data-testid="addon-trigger-scripts-notify-hint">
        Notification targets do not support scripts.
      </p>
    );
  }
  if (workflow) {
    return (
      <p
        className="text-muted-foreground text-xs"
        data-testid="addon-trigger-scripts-workflow-hint"
      >
        Workflow targets do not support scripts.
      </p>
    );
  }
  return (
    <TriggerScriptsField
      orgId={orgId}
      addonId={addonId}
      instanceId={instanceId}
      scripts={scripts}
      scriptOnly={scriptOnly}
      {...(standard.scripts?.label === undefined ? {} : { title: standard.scripts.label })}
      {...(standard.scripts?.help === undefined ? {} : { description: standard.scripts.help })}
      onChange={onChange}
    />
  );
}

export function TriggerInspectionBlocks({
  orgId,
  addonId,
  automation,
  notify,
  workflow,
  scriptsError,
  validation,
}: {
  orgId: string;
  addonId: string;
  automation: ClientAutomation | null;
  notify: boolean;
  workflow: boolean;
  scriptsError: string | null;
  validation: Record<string, string>;
}) {
  const hasErrors = Object.keys(validation).length > 0;
  return (
    <>
      {automation === null || notify || workflow ? null : (
        <TriggerScriptRunsList orgId={orgId} addonId={addonId} instanceId={automation.id} />
      )}
      {automation === null ? null : (
        <TriggerFiresList orgId={orgId} addonId={addonId} instanceId={automation.id} />
      )}
      {scriptsError === null ? null : <p className="text-destructive text-xs">{scriptsError}</p>}
      {hasErrors ? (
        <p className="text-destructive text-xs">Fill the required settings before saving.</p>
      ) : null}
    </>
  );
}
