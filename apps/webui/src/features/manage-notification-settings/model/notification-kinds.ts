import type { NotificationKind } from '@harnesys/contracts';

export interface NotificationKindOption {
  kind: NotificationKind;
  label: string;
  description: string;
}

export const NOTIFICATION_KIND_OPTIONS: readonly NotificationKindOption[] = [
  {
    kind: 'assignment',
    label: 'Assignments',
    description: 'Work assigned to you on an issue or thread.',
  },
  {
    kind: 'mention',
    label: 'Mentions',
    description: 'Someone mentions you in a thread or issue.',
  },
  {
    kind: 'escalation',
    label: 'Escalations',
    description: 'An escalation policy routes work to you.',
  },
  {
    kind: 'structure',
    label: 'Structure changes',
    description: 'Changes to units, teams, or reporting lines.',
  },
  {
    kind: 'agent',
    label: 'Agent attention',
    description: 'An agent pauses or a run needs your input.',
  },
  {
    kind: 'approval',
    label: 'Approvals',
    description: 'An agent or tool needs your approval to continue.',
  },
  {
    kind: 'system',
    label: 'System notices',
    description: 'Organization-wide notices and maintenance.',
  },
  {
    kind: 'workflow',
    label: 'Workflows',
    description: 'A workflow needs input, pauses, fails, or finishes.',
  },
  {
    kind: 'feed',
    label: 'Feeds',
    description: 'New entries in feeds you subscribe to, including the daily digest.',
  },
  {
    kind: 'skill_update',
    label: 'Skill updates',
    description: 'An agent proposes a change to an organization skill for your approval.',
  },
];

export function toggleNotificationKind(
  kinds: readonly NotificationKind[],
  kind: NotificationKind,
  enabled: boolean,
): NotificationKind[] {
  const next = new Set(kinds);
  if (enabled) {
    next.add(kind);
  } else {
    next.delete(kind);
  }
  return NOTIFICATION_KIND_OPTIONS.map((option) => option.kind).filter((option) =>
    next.has(option),
  );
}

export function sameNotificationKinds(
  left: readonly NotificationKind[],
  right: readonly NotificationKind[],
): boolean {
  if (left.length !== right.length) {
    return false;
  }
  const rightSet = new Set(right);
  return left.every((kind) => rightSet.has(kind));
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
