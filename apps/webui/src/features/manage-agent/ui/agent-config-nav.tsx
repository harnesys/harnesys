import {
  ArrowLeftIcon,
  BotIcon,
  BrainIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  FolderKeyIcon,
  FoldVerticalIcon,
  GaugeIcon,
  LayersIcon,
  type LucideIcon,
  PlugIcon,
  ServerIcon,
  ShieldAlertIcon,
  SlidersHorizontalIcon,
  UserRoundIcon,
  WebhookIcon,
  WorkflowIcon,
} from 'lucide-react';
import { cn } from '@/shared/lib/utils';
import { SettingsNav } from '@/widgets/settings-nav/settings-nav';
export type AgentConfigCategory =
  | 'identity'
  | 'access'
  | 'autoMode'
  | 'modes'
  | 'capabilities'
  | 'compaction'
  | 'memory'
  | 'execution'
  | 'integrations'
  | 'hooks'
  | 'graph'
  | 'limits'
  | 'subagents';
export interface AgentConfigNavItem {
  id: AgentConfigCategory;
  label: string;
  icon: LucideIcon;
}
export const AGENT_CONFIG_CATEGORIES: AgentConfigNavItem[] = [
  { id: 'identity', label: 'Identity', icon: UserRoundIcon },
  { id: 'capabilities', label: 'Capabilities', icon: LayersIcon },
  { id: 'access', label: 'Access', icon: FolderKeyIcon },
  { id: 'autoMode', label: 'Auto mode', icon: ShieldAlertIcon },
  { id: 'execution', label: 'Execution', icon: ServerIcon },
  { id: 'integrations', label: 'Integrations', icon: PlugIcon },
  { id: 'limits', label: 'Limits', icon: GaugeIcon },
  { id: 'compaction', label: 'Context', icon: FoldVerticalIcon },
  { id: 'memory', label: 'Memory', icon: BrainIcon },
  { id: 'graph', label: 'Graph', icon: WorkflowIcon },
  { id: 'subagents', label: 'Subagents', icon: BotIcon },
  { id: 'hooks', label: 'Hooks', icon: WebhookIcon },
  { id: 'modes', label: 'Modes', icon: SlidersHorizontalIcon },
];

export function filterAgentConfigCategories(options: {
  isDelegate: boolean;
  showSubagents: boolean;
}): AgentConfigNavItem[] {
  return AGENT_CONFIG_CATEGORIES.filter((item) => {
    if (
      options.isDelegate &&
      (item.id === 'modes' || item.id === 'hooks' || item.id === 'subagents')
    ) {
      return false;
    }
    if (item.id === 'subagents' && !options.showSubagents) {
      return false;
    }
    return true;
  });
}

export function shouldResetAgentConfigCategory(
  category: AgentConfigCategory,
  options: { showSubagents: boolean },
): boolean {
  return category === 'subagents' && !options.showSubagents;
}
export interface AgentConfigCategoryNavProps {
  categories: AgentConfigNavItem[];
  category: AgentConfigCategory;
  onSelect: (category: AgentConfigCategory) => void;
  backLabel?: string | null;
  onBack?: () => void;
  className?: string;
}
export function AgentConfigCategoryNav({
  categories,
  category,
  onSelect,
  backLabel,
  onBack,
  className,
}: AgentConfigCategoryNavProps) {
  return (
    <div
      className={cn(
        'flex w-full min-w-0 shrink-0 flex-col border-b md:w-44 md:border-b-0',
        className,
      )}
    >
      {backLabel != null && onBack ? (
        <button
          type="button"
          onClick={onBack}
          className="mx-2 mt-1 mb-1 flex items-center gap-1.5 rounded-md px-2.5 py-1.5 text-left text-muted-foreground text-sm hover:bg-sidebar-accent/50 hover:text-foreground"
          data-testid="agent-config-back"
        >
          <ArrowLeftIcon className="size-3.5 shrink-0" />
          {backLabel}
        </button>
      ) : null}
      <div className="min-h-0 min-w-0 overflow-hidden md:overflow-y-auto">
        <SettingsNav
          groups={[{ id: 'agent', items: categories }]}
          active={category}
          onSelect={(id) => onSelect(id as AgentConfigCategory)}
          testIdPrefix="agent-config-nav"
          mobileLayout="tabs"
          className="px-1 py-1 pb-2 md:gap-0.5 md:px-2 md:py-2"
        />
      </div>
    </div>
  );
}
export function GraphContentNavToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      title={open ? 'Hide sections' : 'Show sections'}
      data-testid="agent-config-graph-nav-toggle"
      className={cn(
        'absolute top-1/2 left-0 z-20 hidden size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full md:flex',
        'border border-border/40 bg-popover/95 text-muted-foreground/50 shadow-md backdrop-blur-sm',
        'opacity-50 transition-[opacity,color,border-color] duration-150',
        'hover:border-border hover:text-foreground hover:opacity-100',
        'focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
      )}
    >
      {open ? <ChevronLeftIcon className="size-3" /> : <ChevronRightIcon className="size-3" />}
    </button>
  );
}
