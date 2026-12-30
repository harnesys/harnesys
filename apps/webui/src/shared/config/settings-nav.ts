import type { LucideIcon } from 'lucide-react';
import {
  AppWindowIcon,
  BellIcon,
  BlocksIcon,
  BoxesIcon,
  BracesIcon,
  BrainIcon,
  Building2Icon,
  ChartColumnIcon,
  CircleDotIcon,
  CircleUserIcon,
  ClockIcon,
  CodeIcon,
  CpuIcon,
  GaugeIcon,
  GitBranchIcon,
  GlobeIcon,
  HeartHandshakeIcon,
  KeyRoundIcon,
  LayersIcon,
  MessageSquareIcon,
  NetworkIcon,
  PackageIcon,
  PuzzleIcon,
  RefreshCwIcon,
  ScrollTextIcon,
  ServerIcon,
  ShieldAlertIcon,
  SmartphoneIcon,
  SunIcon,
  UsersIcon,
  WrenchIcon,
} from 'lucide-react';

export { WINDOW_SETTINGS_CATEGORIES, type WindowSettingsCategory } from './settings-categories';

export interface SettingsNavItem {
  id: string;
  label: string;
  description?: string;
  icon: LucideIcon;
}
export interface SettingsNavGroup {
  id: string;
  label?: string;
  items: SettingsNavItem[];
}

/** Ordered by day-to-day usage: the most visited sections come first. */
export const WINDOW_SETTINGS_GROUPS: SettingsNavGroup[] = [
  {
    id: 'account',
    items: [
      {
        id: 'account',
        label: 'Account',
        description: 'Profile, password and sessions for this user on this host.',
        icon: CircleUserIcon,
      },
    ],
  },
  {
    id: 'organization',
    label: 'Organization',
    items: [
      {
        id: 'structure',
        label: 'Structure',
        description: 'Units, leads, members, and reporting lines.',
        icon: NetworkIcon,
      },
      {
        id: 'members',
        label: 'Members',
        description: 'People and agents in this organization.',
        icon: UsersIcon,
      },
      {
        id: 'escalations',
        label: 'Escalation policies',
        description: 'What happens when work stops moving.',
        icon: ClockIcon,
      },
      {
        id: 'usage',
        label: 'Usage',
        description: 'Usage and budgets for this organization.',
        icon: ChartColumnIcon,
      },
      {
        id: 'limits',
        label: 'Limits',
        description: 'How many runs and LLM calls may be in flight at once, per scope.',
        icon: GaugeIcon,
      },
      {
        id: 'audit',
        label: 'Audit',
        description: 'Security and fleet events for this organization.',
        icon: ScrollTextIcon,
      },
      {
        id: 'general',
        label: 'General',
        description: 'Organization name, description, leave, and delete.',
        icon: Building2Icon,
      },
    ],
  },
  {
    id: 'agent-setup',
    label: 'Agent setup',
    items: [
      {
        id: 'skills',
        label: 'Skills',
        description: 'Organization skills (SKILL.md under org skills dir).',
        icon: WrenchIcon,
      },
      {
        id: 'mcp',
        label: 'MCP',
        description: 'Organization MCP servers in mcp.json.',
        icon: PuzzleIcon,
      },
      {
        id: 'modes',
        label: 'Mode presets',
        description: 'Permission and pack presets for agent modes.',
        icon: CircleDotIcon,
      },
      {
        id: 'memory',
        label: 'Memory',
        description: 'Model pins and background passes shared by all agents in this organization.',
        icon: BrainIcon,
      },
      {
        id: 'guard',
        label: 'Content guard',
        description: 'Screens untrusted content with a decision model before agents read it.',
        icon: ShieldAlertIcon,
      },
      {
        id: 'auto-mode',
        label: 'Auto mode',
        description:
          'Classifier auto-approves routine permission asks, denies irreversible actions, and asks a person when unsure.',
        icon: ShieldAlertIcon,
      },
      {
        id: 'packages',
        label: 'Packages',
        description: 'Capability packs and tool catalog for this organization.',
        icon: PackageIcon,
      },
      {
        id: 'addons',
        label: 'Add-ons',
        description: 'Connect integrations and enable add-ons for this organization.',
        icon: PuzzleIcon,
      },
      {
        id: 'plugins',
        label: 'Plugins',
        description: 'Organization plugins under pluginsDir / plugins-data.',
        icon: BlocksIcon,
      },
      {
        id: 'lsp',
        label: 'LSP',
        description:
          'Language servers, linters, and runtime limits for editor and agent diagnostics.',
        icon: BracesIcon,
      },
      {
        id: 'toolchain',
        label: 'Toolchain',
        description: 'Language runtimes, versions, and PATH resolution for this host.',
        icon: BoxesIcon,
      },
      {
        id: 'browser',
        label: 'Browser',
        description: 'Web search defaults and per-host browser engines for the web pack.',
        icon: GlobeIcon,
      },
    ],
  },
  {
    id: 'integrations',
    label: 'Integrations',
    items: [
      {
        id: 'providers',
        label: 'Providers',
        description: 'LLM and embedding endpoints available to every agent.',
        icon: CpuIcon,
      },
      {
        id: 'apps',
        label: 'Apps',
        description: 'Application and account connections shared by every add-on.',
        icon: AppWindowIcon,
      },
      {
        id: 'secrets',
        label: 'Secrets',
        description: 'Encrypted secrets and readable variables for integrations.',
        icon: KeyRoundIcon,
      },
    ],
  },
  {
    id: 'infrastructure',
    label: 'Infrastructure',
    items: [
      {
        id: 'hosts',
        label: 'Hosts',
        description: 'Machines this organization can reach: SSH connections and fleet workers.',
        icon: ServerIcon,
      },
      {
        id: 'profiles',
        label: 'Execution',
        description: 'Pools of hosts where agents may run.',
        icon: LayersIcon,
      },
    ],
  },
  {
    id: 'workspace',
    label: 'Workspace',
    items: [
      {
        id: 'appearance',
        label: 'Appearance',
        description: 'Theme, scale, and accent.',
        icon: SunIcon,
      },
      {
        id: 'chat',
        label: 'Chat',
        description: 'Font size, detail mode, prompt enhancer, and voice audio.',
        icon: MessageSquareIcon,
      },
      {
        id: 'editor',
        label: 'Editor',
        description: 'Font, tabs, wrapping, minimap, and whitespace for the code editor.',
        icon: CodeIcon,
      },
      {
        id: 'vcs',
        label: 'VCS',
        description: 'Commit message model and format, git diagnostics, and status colors.',
        icon: GitBranchIcon,
      },
      {
        id: 'notifications',
        label: 'Notifications',
        description: 'Push notifications, channels, and sounds.',
        icon: BellIcon,
      },
      {
        id: 'updates',
        label: 'Updates',
        description: 'Current version, release notes, and auto-update.',
        icon: RefreshCwIcon,
      },
      {
        id: 'install',
        label: 'Install app',
        description: 'Run Harnesys on this phone, tablet, or desktop as an installed app.',
        icon: SmartphoneIcon,
      },
    ],
  },
  {
    id: 'support',
    items: [
      {
        id: 'support',
        label: 'Support',
        description: 'Ways to back the project, if Harnesys earns it.',
        icon: HeartHandshakeIcon,
      },
    ],
  },
];

const QUICK_SETTINGS_IDS: string[] = [
  'general',
  'structure',
  'members',
  'usage',
  'skills',
  'mcp',
  'addons',
  'plugins',
  'providers',
  'hosts',
  'appearance',
  'chat',
  'editor',
  'notifications',
  'updates',
];

/** Labels overridden in the sidebar gear menu (full settings keep the original label). */
const QUICK_SETTINGS_LABEL_OVERRIDES: Record<string, string> = {
  general: 'Organization',
};

/** Grouped shortcuts surfaced in the sidebar gear menu. */
export const QUICK_SETTINGS_GROUPS: SettingsNavGroup[] = WINDOW_SETTINGS_GROUPS.map((group) => ({
  ...group,
  items: group.items
    .filter((item) => QUICK_SETTINGS_IDS.includes(item.id))
    .map((item) => {
      const label = QUICK_SETTINGS_LABEL_OVERRIDES[item.id];
      return label ? { ...item, label } : item;
    })
    .sort((a, b) => QUICK_SETTINGS_IDS.indexOf(a.id) - QUICK_SETTINGS_IDS.indexOf(b.id)),
})).filter((group) => group.items.length > 0);

export function findSettingsItem(id: string): SettingsNavItem | undefined {
  for (const group of WINDOW_SETTINGS_GROUPS) {
    for (const item of group.items) {
      if (item.id === id) {
        return item;
      }
    }
  }
  return undefined;
}

export function findSettingsGroupLabel(id: string): string | undefined {
  return WINDOW_SETTINGS_GROUPS.find((group) => group.items.some((item) => item.id === id))?.label;
}
