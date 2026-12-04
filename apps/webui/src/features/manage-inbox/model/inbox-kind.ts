import type { InboxItemKind } from '@harnesys/contracts';

const INBOX_KIND_LABELS: Record<InboxItemKind, string> = {
  system: 'System',
  assignment: 'Assignment',
  mention: 'Mention',
  escalation: 'Escalation',
  structure: 'Structure',
  agent: 'Agent',
  approval: 'Approval',
};

export function inboxKindLabel(kind: InboxItemKind): string {
  return INBOX_KIND_LABELS[kind];
}
