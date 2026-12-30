import type { InboxItemKind } from '@harnesys/contracts';
import {
  AtSignIcon,
  BotIcon,
  BrainIcon,
  Building2Icon,
  InboxIcon,
  InfoIcon,
  RssIcon,
  ShieldCheckIcon,
  SparklesIcon,
  TriangleAlertIcon,
  UserPlusIcon,
  WorkflowIcon,
} from 'lucide-react';

const INBOX_KIND_LABELS: Record<InboxItemKind, string> = {
  system: 'System',
  assignment: 'Assignment',
  mention: 'Mention',
  escalation: 'Escalation',
  structure: 'Structure',
  agent: 'Agent',
  approval: 'Approval',
  workflow: 'Workflow',
  feed: 'Feed',
  memory_promotion: 'Memory promotion',
  skill_update: 'Skill update',
};

export function inboxKindLabel(kind: InboxItemKind): string {
  return INBOX_KIND_LABELS[kind];
}

export const INBOX_KIND_ICONS: Record<InboxItemKind, typeof InboxIcon> = {
  system: InfoIcon,
  assignment: UserPlusIcon,
  mention: AtSignIcon,
  escalation: TriangleAlertIcon,
  structure: Building2Icon,
  agent: BotIcon,
  approval: ShieldCheckIcon,
  workflow: WorkflowIcon,
  feed: RssIcon,
  memory_promotion: BrainIcon,
  skill_update: SparklesIcon,
};

export interface InboxTone {
  strip: string;
  icon: string;
  chip: string;
  label: string;
}

const NEUTRAL_TONE: InboxTone = {
  strip: 'border-l-muted-foreground/50',
  icon: 'bg-muted text-foreground',
  chip: 'bg-muted',
  label: 'text-muted-foreground',
};

export const INBOX_KIND_TONES: Record<InboxItemKind, InboxTone> = {
  system: NEUTRAL_TONE,
  structure: NEUTRAL_TONE,
  agent: {
    strip: 'border-l-status-violet',
    icon: 'bg-status-violet/20 text-status-violet',
    chip: 'bg-status-violet/15',
    label: 'text-status-violet',
  },
  assignment: {
    strip: 'border-l-status-info',
    icon: 'bg-status-info/20 text-status-info',
    chip: 'bg-status-info/15',
    label: 'text-status-info',
  },
  mention: {
    strip: 'border-l-live',
    icon: 'bg-live/20 text-live',
    chip: 'bg-live/15',
    label: 'text-live',
  },
  escalation: {
    strip: 'border-l-status-warn',
    icon: 'bg-status-warn/20 text-status-warn',
    chip: 'bg-status-warn/15',
    label: 'text-status-warn',
  },
  approval: {
    strip: 'border-l-status-ok',
    icon: 'bg-status-ok/20 text-status-ok',
    chip: 'bg-status-ok/15',
    label: 'text-status-ok',
  },
  workflow: {
    strip: 'border-l-status-violet',
    icon: 'bg-status-violet/20 text-status-violet',
    chip: 'bg-status-violet/15',
    label: 'text-status-violet',
  },
  feed: {
    strip: 'border-l-status-info',
    icon: 'bg-status-info/20 text-status-info',
    chip: 'bg-status-info/15',
    label: 'text-status-info',
  },
  memory_promotion: {
    strip: 'border-l-status-warn',
    icon: 'bg-status-warn/20 text-status-warn',
    chip: 'bg-status-warn/15',
    label: 'text-status-warn',
  },
  skill_update: {
    strip: 'border-l-status-warn',
    icon: 'bg-status-warn/20 text-status-warn',
    chip: 'bg-status-warn/15',
    label: 'text-status-warn',
  },
};
