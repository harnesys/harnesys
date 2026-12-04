import {
  GitBranchIcon,
  HardDriveIcon,
  InboxIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  MessagesSquareIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  ZapIcon,
} from 'lucide-react';
export type SidebarSectionId =
  | 'inbox'
  | 'threads'
  | 'issues'
  | 'projects'
  | 'dashboards'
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
  projects: { label: 'Sources', icon: HardDriveIcon },
  dashboards: { label: 'Dashboards', icon: LayoutDashboardIcon },
  automations: { label: 'Automations', icon: ZapIcon },
  git: { label: 'Git', icon: GitBranchIcon },
  terminal: { label: 'Terminal', icon: SquareTerminalIcon },
};
