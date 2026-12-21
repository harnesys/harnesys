export const AUTOMATION_TARGET_KINDS = [
  'current',
  'new',
  'existing',
  'script',
  'notify',
  'workflow',
] as const;
export type AutomationTargetKind = (typeof AUTOMATION_TARGET_KINDS)[number];

export const AUTOMATION_UPDATE_TARGET_KINDS = [
  'current',
  'new',
  'existing',
  'script',
  'notify',
  'workflow',
] as const;
export type AutomationUpdateTargetKind = (typeof AUTOMATION_UPDATE_TARGET_KINDS)[number];

export interface TargetFields {
  threadId?: string;
  agentId?: string;
  modeId?: string;
  workspace?: Record<string, unknown>;
  scripts?: Record<string, unknown>;
  workflowId?: string;
  workflowVersion?: string;
  args?: Record<string, unknown>;
}

export interface AutomationCreateToolInput extends TargetFields {
  addonId?: string;
  kind?: string;
  label: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
  targetKind: AutomationTargetKind;
  clientKey?: string;
  once?: boolean;
  channel?: string;
  recipient?: Record<string, string>;
}

export interface AutomationUpdateToolInput extends TargetFields {
  instanceId: string;
  label?: string;
  config?: Record<string, unknown>;
  instructions?: string;
  enabled?: boolean;
  targetKind?: AutomationUpdateTargetKind;
  once?: boolean;
  channel?: string;
  recipient?: Record<string, string>;
}

export interface UpdateTargetPayload {
  target?: Record<string, unknown>;
  replaceTarget?: boolean;
  originThreadId?: string;
}
