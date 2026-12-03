import {
  BotIcon,
  GitBranchIcon,
  HardDriveIcon,
  HashIcon,
  InboxIcon,
  LayoutDashboardIcon,
  type LucideIcon,
  MessageCircleIcon,
  SquareKanbanIcon,
  SquareTerminalIcon,
  ZapIcon,
} from 'lucide-react';
export type SidebarSectionId =
  | 'inbox'
  | 'direct'
  | 'agents'
  | 'channels'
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
  direct: { label: 'Direct messages', icon: MessageCircleIcon },
  agents: { label: 'Agents', icon: BotIcon },
  channels: { label: 'Channels', icon: HashIcon },
  issues: { label: 'Issues', icon: SquareKanbanIcon },
  projects: { label: 'Sources', icon: HardDriveIcon },
  dashboards: { label: 'Dashboards', icon: LayoutDashboardIcon },
  automations: { label: 'Automations', icon: ZapIcon },
  git: { label: 'Git', icon: GitBranchIcon },
  terminal: { label: 'Terminal', icon: SquareTerminalIcon },
};
