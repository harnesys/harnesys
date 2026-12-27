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

/** Notification targets are valid for every trigger kind the target block is shown for. */
export function supportsNotifyTarget(
  descriptor: Pick<AddonTriggerDescriptor, 'standard'>,
): boolean {
  return descriptor.standard?.target?.disabled !== true;
}

export interface TriggerTargetDraft {
  kind?: AddonTriggerTargetKind;
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: WorkspaceRef;
  scripts?: TriggerScripts;
  channel?: string;
  recipient?: Record<string, FieldValue>;
  workflowId?: string;
  workflowVersion?: string;
  workflowArgs?: string;
}

function workflowArgsTextOf(value: unknown): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'object' || Array.isArray(value)) {
    return undefined;
  }
  return Object.keys(value as Record<string, unknown>).length === 0
    ? ''
    : JSON.stringify(value, null, 2);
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
  const workflowArgs = workflowArgsTextOf(record.args);
  return {
    ...(record.kind === 'notify' ? { kind: 'notify' as const } : {}),
    ...(record.kind === 'script' ? { kind: 'script' as const } : {}),
    ...(record.kind === 'workflow' ? { kind: 'workflow' as const } : {}),
    ...(typeof record.threadId === 'string' ? { threadId: record.threadId } : {}),
    ...(typeof record.agentId === 'string' ? { agentId: record.agentId } : {}),
    ...(typeof record.modeId === 'string' ? { modeId: record.modeId } : {}),
    ...(workspace.success ? { workspace: workspace.data } : {}),
    ...(scripts.success ? { scripts: scripts.data } : {}),
    ...(typeof record.channel === 'string' ? { channel: record.channel } : {}),
    ...(recipient === undefined ? {} : { recipient }),
    ...(typeof record.workflowId === 'string' ? { workflowId: record.workflowId } : {}),
    ...(typeof record.workflowVersion === 'string'
      ? { workflowVersion: record.workflowVersion }
      : {}),
    ...(workflowArgs === undefined ? {} : { workflowArgs }),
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
  if (kind === 'workflow') {
    return 'workflow';
  }
  return 'thread';
}

export interface WorkflowArgsParse {
  args: Record<string, unknown> | null;
  error: string | null;
}

export function parseWorkflowArgs(text: string): WorkflowArgsParse {
  const trimmed = text.trim();
  if (trimmed === '') {
    return { args: {}, error: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    return { args: null, error: 'Workflow arguments must be valid JSON.' };
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { args: null, error: 'Workflow arguments must be a JSON object.' };
  }
  return { args: parsed as Record<string, unknown>, error: null };
}

export function workflowDraftError(
  draft: Pick<AddonTriggerDraft, 'workflowId' | 'workflowArgs'>,
): string | null {
  if (draft.workflowId.trim() === '') {
    return 'Choose a workflow to run.';
  }
  return parseWorkflowArgs(draft.workflowArgs).error;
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
    workflowId: input.target.workflowId ?? '',
    workflowVersion: input.target.workflowVersion ?? '',
    workflowArgs: input.target.workflowArgs ?? '',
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
  workflowError: string | null;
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
  if (input.draft.targetKind === 'workflow') {
    return input.workflowError === null;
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

export function workflowBodyOf(triggerId: string, draft: AddonTriggerDraft): AddonTriggerBody {
  const error = workflowDraftError(draft);
  if (error !== null) {
    throw new Error(error);
  }
  const { args } = parseWorkflowArgs(draft.workflowArgs);
  const workflowVersion = draft.workflowVersion.trim();
  const hasArgs = args !== null && Object.keys(args).length > 0;
  return {
    triggerId,
    label: draft.label.trim(),
    config: draft.config,
    instructions: '',
    target: {
      kind: 'workflow',
      workflowId: draft.workflowId.trim(),
      ...(workflowVersion === '' ? {} : { workflowVersion }),
      ...(hasArgs ? { args: args as Record<string, unknown> } : {}),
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
