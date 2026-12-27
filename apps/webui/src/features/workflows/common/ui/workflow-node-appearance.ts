import type { WorkflowNodeType } from '@harnesys/contracts';
import {
  BellIcon,
  BracesIcon,
  BrainCircuitIcon,
  CirclePlayIcon,
  CircleXIcon,
  CpuIcon,
  FlagIcon,
  GitBranchIcon,
  GitForkIcon,
  GlobeIcon,
  HourglassIcon,
  LayersIcon,
  ListIcon,
  type LucideIcon,
  PlugIcon,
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
  tint: WorkflowNodeTint;
  iconWrap: string;
  handle: string;
  labelClass: string;
}

const TINTS = {
  flow: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--status-info)_10%,transparent)] text-[color-mix(in_oklab,var(--status-info)_68%,var(--muted-foreground))]',
    handle: '!bg-[color-mix(in_oklab,var(--status-info)_68%,var(--muted-foreground))]',
    labelClass: 'text-[color-mix(in_oklab,var(--status-info)_68%,var(--muted-foreground))]',
  },
  steps: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--sidebar-ring)_10%,transparent)] text-[color-mix(in_oklab,var(--sidebar-ring)_68%,var(--muted-foreground))]',
    handle: '!bg-[color-mix(in_oklab,var(--sidebar-ring)_68%,var(--muted-foreground))]',
    labelClass: 'text-[color-mix(in_oklab,var(--sidebar-ring)_68%,var(--muted-foreground))]',
  },
  control: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--status-violet)_10%,transparent)] text-[color-mix(in_oklab,var(--status-violet)_68%,var(--muted-foreground))]',
    handle: '!bg-[color-mix(in_oklab,var(--status-violet)_68%,var(--muted-foreground))]',
    labelClass: 'text-[color-mix(in_oklab,var(--status-violet)_68%,var(--muted-foreground))]',
  },
  output: {
    iconWrap:
      'bg-[color-mix(in_oklab,var(--status-ok)_10%,transparent)] text-[color-mix(in_oklab,var(--status-ok)_68%,var(--muted-foreground))]',
    handle: '!bg-[color-mix(in_oklab,var(--status-ok)_68%,var(--muted-foreground))]',
    labelClass: 'text-[color-mix(in_oklab,var(--status-ok)_68%,var(--muted-foreground))]',
  },
  danger: {
    iconWrap: 'bg-destructive/10 text-destructive/75',
    handle: '!bg-destructive/75',
    labelClass: 'text-destructive/75',
  },
} as const;

export type WorkflowNodeTint = keyof typeof TINTS;

const NODE_TYPES: Record<
  WorkflowNodeType,
  { label: string; icon: LucideIcon; tint: WorkflowNodeTint }
> = {
  start: { label: 'Start', icon: CirclePlayIcon, tint: 'flow' },
  end: { label: 'End', icon: FlagIcon, tint: 'flow' },
  agent: { label: 'Agent', icon: SparklesIcon, tint: 'steps' },
  llm: { label: 'LLM', icon: CpuIcon, tint: 'steps' },
  decision: { label: 'Decision', icon: BrainCircuitIcon, tint: 'steps' },
  script: { label: 'Script', icon: TerminalIcon, tint: 'steps' },
  transform: { label: 'Transform', icon: BracesIcon, tint: 'steps' },
  http: { label: 'HTTP', icon: GlobeIcon, tint: 'steps' },
  tool: { label: 'Tool', icon: PlugIcon, tint: 'steps' },
  human: { label: 'Human', icon: UserRoundIcon, tint: 'steps' },
  wait: { label: 'Wait', icon: HourglassIcon, tint: 'steps' },
  branch: { label: 'Branch', icon: GitForkIcon, tint: 'control' },
  parallel: { label: 'Parallel', icon: GitBranchIcon, tint: 'control' },
  foreach: { label: 'Foreach', icon: ListIcon, tint: 'control' },
  loop: { label: 'Loop', icon: Redo2Icon, tint: 'control' },
  subflow: { label: 'Subflow', icon: LayersIcon, tint: 'control' },
  issueOp: { label: 'Issue op', icon: SquarePenIcon, tint: 'output' },
  notify: { label: 'Notify', icon: BellIcon, tint: 'output' },
  note: { label: 'Note', icon: StickyNoteIcon, tint: 'output' },
  fail: { label: 'Fail', icon: CircleXIcon, tint: 'danger' },
};

export function workflowNodeAppearance(type: WorkflowNodeType): WorkflowNodeAppearance {
  const meta = NODE_TYPES[type];
  const tint = TINTS[meta.tint];
  return {
    label: meta.label,
    icon: meta.icon,
    tint: meta.tint,
    iconWrap: tint.iconWrap,
    handle: tint.handle,
    labelClass: tint.labelClass,
  };
}
