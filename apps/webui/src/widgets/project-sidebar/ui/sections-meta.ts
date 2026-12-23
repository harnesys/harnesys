import {
  FlaskConicalIcon,
  FolderIcon,
  GitBranchIcon,
  InboxIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  MessagesSquareIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';
export type SidebarSectionId =
  | 'inbox'
  | 'threads'
  | 'issues'
  | 'projects'
  | 'dashboards'
  | 'evals'
  | 'workflows'
  | 'automations'
  | 'git'
  | 'terminal';
export const SECTION_META: Record<
  SidebarSectionId,
  {
    label: string;
    icon: LucideIcon;
  }
> = {
  inbox: { label: 'Inbox', icon: InboxIcon },
  threads: { label: 'Threads', icon: MessagesSquareIcon },
  issues: { label: 'Issues', icon: SquareKanbanIcon },
  projects: { label: 'Sources', icon: FolderIcon },
  dashboards: { label: 'Dashboards', icon: LayoutDashboardIcon },
  evals: { label: 'Experiments', icon: FlaskConicalIcon },
  workflows: { label: 'Workflows', icon: WorkflowIcon },
  automations: { label: 'Automations', icon: ZapIcon },
  git: { label: 'Git', icon: GitBranchIcon },
  terminal: { label: 'Terminal', icon: SquareTerminalIcon },
};
