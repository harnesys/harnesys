import type {
  FieldValue,
  TriggerInstanceView,
  TriggerPre,
  TriggerScripts,
  WorkspaceRef,
} from '@harnesys/contracts';
import { hasTriggerScripts, TriggerScriptsSchema, WorkspaceRefSchema } from '@harnesys/contracts';
import { type AgentMode, DEFAULT_MODE, DEFAULT_MODE_ID } from '@harnesys/studio-shared';
import type { Agent } from '@/entities/agent';
import type { ClientAutomation } from '@/entities/automation';
import type { AddonTriggerDescriptor } from '@/features/manage-addons/lib/view-sections';
import { initialFieldValues } from '@/shared/descriptor-forms';
import { resolveL10n } from '@/shared/lib/l10n';
import type {
  AddonTriggerBody,
  AddonTriggerDraft,
  AddonTriggerTargetKind,
} from '../model/addon-trigger';

export interface TriggerTargetDraft {
  kind?: AddonTriggerTargetKind;
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: WorkspaceRef;
  scripts?: TriggerScripts;
  channel?: string;
  recipient?: Record<string, FieldValue>;
}

function recipientOf(target: Record<string, unknown>): Record<string, FieldValue> | undefined {
  const raw = target.recipient;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const recipient: Record<string, FieldValue> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    recipient[key] = typeof value === 'object' ? JSON.stringify(value) : String(value ?? '');
  }
  return recipient;
}

export function targetOf(target: unknown): TriggerTargetDraft {
  if (!target || typeof target !== 'object' || Array.isArray(target)) {
    return {};
  }
  const record = target as Record<string, unknown>;
  const workspace = WorkspaceRefSchema.safeParse(record.workspace);
  const scripts = TriggerScriptsSchema.safeParse(record.scripts);
  const recipient = recipientOf(record);
  return {
    ...(record.kind === 'notify' ? { kind: 'notify' as const } : {}),
    ...(record.kind === 'script' ? { kind: 'script' as const } : {}),
    ...(typeof record.threadId === 'string' ? { threadId: record.threadId } : {}),
    ...(typeof record.agentId === 'string' ? { agentId: record.agentId } : {}),
    ...(typeof record.modeId === 'string' ? { modeId: record.modeId } : {}),
    ...(workspace.success ? { workspace: workspace.data } : {}),
    ...(scripts.success ? { scripts: scripts.data } : {}),
    ...(typeof record.channel === 'string' ? { channel: record.channel } : {}),
    ...(recipient === undefined ? {} : { recipient }),
  };
}

/** Stored recipient form: string values only, empty entries dropped. */
export function notifyRecipientOf(recipient: Record<string, FieldValue>): Record<string, string> {
  const output: Record<string, string> = {};
  for (const [key, value] of Object.entries(recipient)) {
    const text = typeof value === 'string' ? value : String(value ?? '');
    if (text !== '') {
      output[key] = text;
    }
  }
  return output;
}

function emptyPre(): TriggerPre {
  return {
    script: { command: '', shell: 'bash', timeoutS: 30 },
    onError: 'skip-run',
    injectStdout: false,
    onWorkspaceMissing: 'skip-run',
  };
}

function targetKindOfDraft(kind: AddonTriggerTargetKind | undefined): AddonTriggerTargetKind {
  if (kind === 'notify') {
    return 'notify';
  }
  if (kind === 'script') {
    return 'script';
  }
  return 'thread';
}

export function scriptScriptsOf(scripts: TriggerScripts | undefined): TriggerScripts {
  const { escalate: _escalate, ...rest } = scripts ?? { acknowledged: false, agent: 'never' };
  return {
    ...rest,
    agent: 'never',
    pre: rest.pre ?? emptyPre(),
  };
}

export function initialDraft(input: {
  descriptor: AddonTriggerDescriptor;
  automation: ClientAutomation | null;
  instance: TriggerInstanceView | null;
  agents: Agent[];
  target: TriggerTargetDraft;
}): AddonTriggerDraft {
  const firstAgent =
    input.agents.find((agent) => agent.id === input.target.agentId) ?? input.agents[0];
  const targetKind = targetKindOfDraft(input.target.kind);
  const scripts =
    input.target.scripts ??
    (targetKind === 'script'
      ? { acknowledged: false, agent: 'never' as const }
      : { acknowledged: false, agent: 'always' as const });
  return {
    label: input.automation?.label ?? resolveL10n(input.descriptor.title, 'en'),
    agentId: firstAgent?.id ?? '',
    targetKind,
    threadId: input.target.threadId ?? '',
    modeId: input.target.modeId ?? firstAgent?.defaultModeId ?? DEFAULT_MODE_ID,
    workspace: input.target.workspace ?? null,
    scripts: targetKind === 'script' ? scriptScriptsOf(scripts) : scripts,
    instructions: input.instance?.instructions ?? '',
    channel: input.target.channel ?? 'inbox',
    recipient: input.target.recipient ?? {},
    enabled: input.instance?.status !== 'paused',
    once: input.instance?.once ?? false,
    config: initialFieldValues(
      input.descriptor.configFields ?? [],
      (input.instance?.config ?? {}) as Record<string, FieldValue>,
    ),
  };
}

export interface TriggerFormValidity {
  draft: AddonTriggerDraft;
  notify: boolean;
  missingConnection: boolean;
  instructionsMissing: boolean;
  scriptsError: string | null;
  validation: Record<string, string>;
  notifyReady: boolean;
}

export function triggerCanSave(input: TriggerFormValidity): boolean {
  if (input.draft.label.trim().length === 0) {
    return false;
  }
  if (input.missingConnection || input.instructionsMissing) {
    return false;
  }
  if (Object.keys(input.validation).length > 0) {
    return false;
  }
  if (input.notify) {
    return input.notifyReady;
  }
  if (input.draft.targetKind === 'script') {
    const workspace = input.draft.workspace;
    return (
      workspace !== null &&
      workspace.kind !== 'inherit' &&
      workspace.kind !== 'thread' &&
      input.scriptsError === null
    );
  }
  return input.draft.agentId.length > 0 && input.scriptsError === null;
}

export function scriptBodyOf(triggerId: string, draft: AddonTriggerDraft): AddonTriggerBody {
  const workspace = draft.workspace;
  if (workspace === null || workspace.kind === 'inherit' || workspace.kind === 'thread') {
    throw new Error('Choose a source or folder for the script to run in.');
  }
  return {
    triggerId,
    label: draft.label.trim(),
    config: draft.config,
    instructions: '',
    target: {
      kind: 'script',
      workspace,
      scripts: scriptScriptsOf(draft.scripts),
    },
    enabled: draft.enabled,
    once: draft.once,
  };
}

export function threadBodyOf(
  triggerId: string,
  draft: AddonTriggerDraft,
  threadId: string,
): AddonTriggerBody {
  return {
    triggerId,
    label: draft.label.trim(),
    config: draft.config,
    instructions: draft.instructions.trim(),
    target: {
      threadId,
      agentId: draft.agentId,
      modeId: draft.modeId,
      ...(draft.workspace === null ? {} : { workspace: draft.workspace }),
      ...(hasTriggerScripts(draft.scripts) || draft.scripts.agent !== 'always'
        ? { scripts: draft.scripts }
        : {}),
    },
    enabled: draft.enabled,
    once: draft.once,
  };
}

export function notifyBodyOf(triggerId: string, draft: AddonTriggerDraft): AddonTriggerBody {
  return {
    triggerId,
    label: draft.label.trim(),
    config: draft.config,
    instructions: draft.instructions.trim(),
    target: {
      kind: 'notify',
      channel: draft.channel,
      recipient: notifyRecipientOf(draft.recipient),
    },
    enabled: draft.enabled,
    once: draft.once,
  };
}

export function agentModeItems(
  agents: Agent[],
  agentId: string,
): Array<{ value: string; label: string }> {
  const selectedAgent = agents.find((agent) => agent.id === agentId);
  const agentModes =
    selectedAgent && 'modes' in selectedAgent ? ((selectedAgent.modes ?? []) as AgentMode[]) : [];
  return [
    { value: DEFAULT_MODE_ID, label: DEFAULT_MODE.name },
    ...agentModes.map((mode) => ({ value: mode.id, label: mode.name })),
  ];
}
