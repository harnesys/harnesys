import type { WorkflowNodeType } from '@harnesys/contracts';
import {
  BellIcon,
  BracesIcon,
  BrainCircuitIcon,
  CirclePlayIcon,
  CircleXIcon,
  FlagIcon,
  GitBranchIcon,
  GitForkIcon,
  HourglassIcon,
  LayersIcon,
  ListIcon,
  type LucideIcon,
  Redo2Icon,
  SparklesIcon,
  SquarePenIcon,
  StickyNoteIcon,
  TerminalIcon,
  UserRoundIcon,
} from 'lucide-react';

export interface WorkflowNodeAppearance {
  label: string;
  icon: LucideIcon;
  iconWrap: string;
  handle: string;
  labelClass: string;
}

const TINTS = {
  core: {
    iconWrap: 'bg-muted text-muted-foreground',
    handle: '!bg-muted-foreground',
    labelClass: 'text-muted-foreground',
  },
  agent: {
    iconWrap: 'bg-secondary text-foreground',
    handle: '!bg-foreground/50',
    labelClass: 'text-foreground/70',
  },
  tool: {
    iconWrap: 'bg-[color-mix(in_oklab,var(--chart-2)_22%,transparent)] text-[color:var(--chart-2)]',
    handle: '!bg-[color:var(--chart-2)]',
    labelClass: 'text-[color:var(--chart-2)]',
  },
  control: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--sidebar-ring)_20%,transparent)] text-[color:var(--sidebar-ring)]',
    handle: '!bg-[color:var(--sidebar-ring)]',
    labelClass: 'text-[color:var(--sidebar-ring)]',
  },
  decision: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--status-violet)_20%,transparent)] text-[color:var(--status-violet)]',
    handle: '!bg-[color:var(--status-violet)]',
    labelClass: 'text-[color:var(--status-violet)]',
  },
  danger: {
    iconWrap: 'bg-destructive/10 text-destructive',
    handle: '!bg-destructive',
    labelClass: 'text-destructive',
  },
} as const;

type TintKey = keyof typeof TINTS;

const NODE_TYPES: Record<WorkflowNodeType, { label: string; icon: LucideIcon; tint: TintKey }> = {
  start: { label: 'Start', icon: CirclePlayIcon, tint: 'core' },
  end: { label: 'End', icon: FlagIcon, tint: 'core' },
  agent: { label: 'Agent', icon: SparklesIcon, tint: 'agent' },
  decision: { label: 'Decision', icon: BrainCircuitIcon, tint: 'decision' },
  script: { label: 'Script', icon: TerminalIcon, tint: 'tool' },
  transform: { label: 'Transform', icon: BracesIcon, tint: 'tool' },
  branch: { label: 'Branch', icon: GitForkIcon, tint: 'control' },
  parallel: { label: 'Parallel', icon: GitBranchIcon, tint: 'control' },
  foreach: { label: 'Foreach', icon: ListIcon, tint: 'control' },
  loop: { label: 'Loop', icon: Redo2Icon, tint: 'control' },
  subflow: { label: 'Subflow', icon: LayersIcon, tint: 'agent' },
  human: { label: 'Human', icon: UserRoundIcon, tint: 'agent' },
  wait: { label: 'Wait', icon: HourglassIcon, tint: 'control' },
  issueOp: { label: 'Issue op', icon: SquarePenIcon, tint: 'tool' },
  notify: { label: 'Notify', icon: BellIcon, tint: 'tool' },
  note: { label: 'Note', icon: StickyNoteIcon, tint: 'core' },
  fail: { label: 'Fail', icon: CircleXIcon, tint: 'danger' },
};

export function workflowNodeAppearance(type: WorkflowNodeType): WorkflowNodeAppearance {
  const meta = NODE_TYPES[type];
  const tint = TINTS[meta.tint];
  return {
    label: meta.label,
    icon: meta.icon,
    iconWrap: tint.iconWrap,
    handle: tint.handle,
    labelClass: tint.labelClass,
  };
}
