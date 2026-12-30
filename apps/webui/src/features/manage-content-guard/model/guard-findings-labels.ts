import type { GuardFindingAction, GuardSeam, GuardVerdictLabel } from '@harnesys/contracts';

export const SEAM_LABELS: Record<GuardSeam, string> = {
  tool_output: 'Tool output',
  external_event: 'Inbound message',
  trigger_event: 'Trigger event',
  memory_fact: 'Memory fact',
  skill: 'Skill',
};

export const ACTION_LABELS: Record<GuardFindingAction, string> = {
  pass: 'Passed',
  tag: 'Tagged',
  quarantine: 'Quarantined',
  block: 'Blocked',
  skipped: 'Skipped',
};

export const ACTION_TONE: Record<GuardFindingAction, string> = {
  pass: 'border-border bg-muted/60 text-muted-foreground',
  tag: 'border-status-warn/30 bg-status-warn/10 text-status-warn',
  quarantine: 'border-destructive/30 bg-destructive/10 text-destructive',
  block: 'border-destructive/30 bg-destructive/10 text-destructive',
  skipped: 'border-border bg-muted/60 text-muted-foreground',
};

export const LABEL_TEXT: Record<GuardVerdictLabel, string> = {
  none: 'No issue',
  injection_attempt: 'Injection attempt',
  policy_violation: 'Policy violation',
  credential_leak: 'Credential leak',
};

export const SEAM_OPTIONS: readonly (GuardSeam | '')[] = [
  '',
  'tool_output',
  'external_event',
  'trigger_event',
  'memory_fact',
  'skill',
];

export const ACTION_OPTIONS: readonly (GuardFindingAction | '')[] = [
  '',
  'pass',
  'tag',
  'quarantine',
  'block',
  'skipped',
];

export const LABEL_OPTIONS: readonly (GuardVerdictLabel | '')[] = [
  '',
  'injection_attempt',
  'policy_violation',
  'credential_leak',
];
