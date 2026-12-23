import {
  Building2Icon,
  CheckCircle2Icon,
  CompassIcon,
  FolderTreeIcon,
  InboxIcon,
  LayoutDashboardIcon,
  LayoutGridIcon,
  LayoutListIcon,
  type LucideIcon,
  MessagesSquareIcon,
  Settings2Icon,
  SparklesIcon,
  SquareKanbanIcon,
  WorkflowIcon,
  ZapIcon,
} from 'lucide-react';

export type TourPlacement = 'auto' | 'center' | 'top' | 'bottom' | 'left' | 'right';

export interface TourStep {
  id: string;
  eyebrow: string;
  title: string;
  body: string;
  icon: LucideIcon;
  target?: string;
  fallbackTarget?: string;
  placement?: TourPlacement;
  primaryLabel?: string;
}

export const TOUR_STEPS: readonly TourStep[] = [
  {
    id: 'welcome',
    eyebrow: 'Quick tour',
    title: 'Welcome to Harnesys',
    body: "Your organization is ready. Let's take a two-minute look around so you know where work gets done — agents, boards, dashboards, and the assistant that can set things up for you.",
    icon: SparklesIcon,
    placement: 'center',
    primaryLabel: 'Start tour',
  },
  {
    id: 'organization',
    eyebrow: 'Organization',
    title: 'This is your workspace',
    body: 'Everything on screen belongs to this organization. Use this menu to switch organizations, create a new one, or join another relay.',
    icon: Building2Icon,
    target: '[data-tour="org-header"]',
    placement: 'bottom',
  },
  {
    id: 'sidebar',
    eyebrow: 'Navigation',
    title: 'Your command center',
    body: 'The sidebar is the map of Harnesys: Inbox, Threads, Issues, Sources, Dashboards, Workflows, Automations, Git and Terminal. Reorder, hide and resize sections to match how you work.',
    icon: LayoutListIcon,
    target: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'inbox',
    eyebrow: 'Inbox',
    title: 'Approvals and waiting work',
    body: 'When an agent needs a decision, an approval or a question lands in Inbox. Review it and respond without hunting through threads.',
    icon: InboxIcon,
    target: '[data-tour-section="inbox"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'threads',
    eyebrow: 'Threads',
    title: 'Talk to your agents',
    body: 'Every conversation with an agent lives in a thread. Send a task, follow tool calls and approve actions as they happen. Open the inspector to see the agent’s files, memory and requests.',
    icon: MessagesSquareIcon,
    target: '[data-tour-section="threads"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'issues',
    eyebrow: 'Issues & boards',
    title: 'Turn work into a flow',
    body: 'Boards hold tasks as issues in columns. Add rules so entering a column can assign an agent and start a run automatically — and watch the work move itself.',
    icon: SquareKanbanIcon,
    target: '[data-tour-section="issues"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'sources',
    eyebrow: 'Sources',
    title: 'Projects and repositories',
    body: 'Attach folders, git repositories or cloud sources here. Files, Git history, terminals and agent workspaces all hang off these projects.',
    icon: FolderTreeIcon,
    target: '[data-tour-section="projects"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'dashboards',
    eyebrow: 'Dashboards',
    title: 'See the whole picture',
    body: 'Dashboards turn org data into live widgets. Ask an agent to build dashboards for spend, fleet health or work in flight, then refine the widgets by hand.',
    icon: LayoutDashboardIcon,
    target: '[data-tour-section="dashboards"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'workflows',
    eyebrow: 'Workflows',
    title: 'Chain multi-step runs',
    body: 'Workflows connect agent steps with branches, approvals and reusable inputs. Build a pipeline once, then run it with different arguments.',
    icon: WorkflowIcon,
    target: '[data-tour-section="workflows"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'automations',
    eyebrow: 'Automations',
    title: 'Let work run on its own',
    body: 'Connect a schedule or external event to an agent. Each automation keeps its own instructions, workspace and optional scripts.',
    icon: ZapIcon,
    target: '[data-tour-section="automations"]',
    fallbackTarget: '[data-tour="sidebar"]',
    placement: 'right',
  },
  {
    id: 'workspace',
    eyebrow: 'Workspace',
    title: 'Start from here',
    body: 'Open items appear here as tabs you can split and arrange. With nothing open, start a new thread, issue, browser preview or automation in one click.',
    icon: LayoutGridIcon,
    target: '[data-tour="quick-create"]',
    placement: 'auto',
  },
  {
    id: 'assistant',
    eyebrow: 'Assistant',
    title: 'Help is always one click away',
    body: 'The sparkles button opens your AI assistant. It knows Harnesys, can explain any screen, and can perform setup steps for you.',
    icon: SparklesIcon,
    target: '[data-tour="assistant-toggle"]',
    placement: 'right',
  },
  {
    id: 'settings',
    eyebrow: 'Settings',
    title: 'Control the whole org',
    body: 'Open settings to manage providers and models, members and access, hosts and fleet, vault secrets, usage and appearance.',
    icon: Settings2Icon,
    target: '[data-tour="settings-menu"]',
    placement: 'right',
  },
  {
    id: 'finish',
    eyebrow: 'All set',
    title: 'You’re ready to go',
    body: 'Start a thread to talk to an agent, or ask the assistant for help anytime. You can replay this tour from the compass button whenever you need a refresher.',
    icon: CheckCircle2Icon,
    placement: 'center',
    primaryLabel: 'Start exploring',
  },
];

export const TOUR_TRIGGER_ICON = CompassIcon;
