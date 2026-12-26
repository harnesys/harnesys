import { useQuery } from '@tanstack/react-query';
import {
  ArrowLeftRightIcon,
  BrainIcon,
  FolderIcon,
  type LucideIcon,
  ScanSearchIcon,
  Settings2Icon,
  WorkflowIcon,
} from 'lucide-react';
import { useSessionStore } from '@/entities/session';
import {
  type InspectorTab,
  useDeskStore,
  useSelectedAgent,
  useSelectedThread,
  useThreadEvents,
  useThreadWaiting,
} from '@/features/desk';
import { ThreadSettingsPanel } from '@/features/manage-thread-members';
import { memoryPromotionsQuery } from '@/shared/api';
import { studioFocusProjectId, useStudioLocation } from '@/shared/config/location';
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { FilesPane } from './files-pane';
import { GraphTracePane } from './graph-trace-pane';
import { InspectorPane } from './inspector-pane';
import { InspectorSummary } from './inspector-summary';
import { InstructionsSection } from './instructions-section';
import { MemoryPane } from './memory-pane';
import { RawRequestsPane } from './raw-requests-pane';

const TABS: ReadonlyArray<{ value: InspectorTab; label: string; icon: LucideIcon }> = [
  { value: 'inspector', label: 'Inspector', icon: ScanSearchIcon },
  { value: 'files', label: 'Files', icon: FolderIcon },
  { value: 'memory', label: 'Memory', icon: BrainIcon },
  { value: 'requests', label: 'Requests', icon: ArrowLeftRightIcon },
  { value: 'graph', label: 'Graph trace', icon: WorkflowIcon },
];
const THREAD_SETTINGS_TAB: { value: InspectorTab; label: string; icon: LucideIcon } = {
  value: 'settings',
  label: 'Thread settings',
  icon: Settings2Icon,
};

function MemoryTabBadge({ count }: { count: number }) {
  return (
    <span
      className="pointer-events-none absolute top-0 right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 font-bold font-mono text-[10px] text-black tabular-nums leading-none ring-2 ring-background"
      aria-hidden="true"
      data-testid="inspector-memory-badge"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

function tabAriaLabel(
  tab: { value: InspectorTab; label: string },
  pendingPromotions: number,
): string {
  if (tab.value === 'memory' && pendingPromotions > 0) {
    return `${tab.label} (${pendingPromotions} pending)`;
  }
  return tab.label;
}

function tabTooltip(
  tab: { value: InspectorTab; label: string },
  pendingPromotions: number,
): string {
  if (tab.value === 'memory' && pendingPromotions > 0) {
    return `${tab.label} · ${pendingPromotions} pending`;
  }
  return tab.label;
}

function usePendingPromotions(agent: ReturnType<typeof useSelectedAgent>): number {
  const { focus } = useStudioLocation();
  const scopeId = studioFocusProjectId(focus) ?? agent?.orgId ?? '';
  const promotions = useQuery({
    ...memoryPromotionsQuery(scopeId, agent?.id ?? ''),
    enabled: Boolean(scopeId && agent),
  });
  return promotions.data?.length ?? 0;
}

export function AgentInspector({ width }: { width?: number }) {
  const agent = useSelectedAgent();
  const pendingPromotions = usePendingPromotions(agent);
  const inspectorTab = useDeskStore((state) => state.inspectorTab);
  const thread = useSelectedThread();
  const events = useThreadEvents(thread?.id ?? null);
  const entries = events.reduce(
    (count, event) => (event.type === 'graph.trace' ? count : count + 1),
    0,
  );
  const streaming = useSessionStore(
    (state) => thread !== null && Boolean(state.activeRuns[thread.id]),
  );
  const waiting = useThreadWaiting(thread?.id ?? null);
  let tabs: ReadonlyArray<{ value: InspectorTab; label: string; icon: LucideIcon }> = TABS;
  if (thread) {
    tabs = agent ? [...TABS, THREAD_SETTINGS_TAB] : [THREAD_SETTINGS_TAB];
  }
  const activeTab = tabs.find((tab) => tab.value === inspectorTab) ?? tabs[0];
  if (!agent && !thread) {
    return null;
  }
  if (!activeTab) {
    return null;
  }
  return (
    <aside
      className="flex h-svh w-full shrink-0 flex-col bg-background"
      style={width === undefined ? undefined : { width }}
      data-testid="agent-inspector"
    >
      <header className="shrink-0">
        {agent ? (
          <div className="px-2.5 pt-4 pb-4">
            <InspectorSummary
              agent={agent}
              thread={thread}
              entries={entries}
              streaming={streaming}
              waiting={waiting}
            />
          </div>
        ) : (
          <div className="px-2.5 pt-4 pb-4">
            <p className="truncate px-1.5 font-medium text-[13px] leading-tight">
              {thread?.title || 'Untitled thread'}
            </p>
            <p className="truncate px-1.5 pt-0.5 text-[11px] text-muted-foreground capitalize leading-tight">
              {thread?.kind}
            </p>
          </div>
        )}
        <div className="flex items-center px-2.5">
          <Tabs
            value={activeTab.value}
            className="w-full gap-0"
            onValueChange={(value) => {
              const next = tabs.find((tab) => tab.value === value);
              if (next) {
                useDeskStore.getState().setInspectorTab(next.value);
              }
            }}
          >
            <TabsList aria-label="Inspector tabs" className="w-full">
              {tabs.map((tab) => (
                <Tooltip key={tab.value}>
                  <TooltipTrigger
                    render={
                      <TabsTrigger
                        value={tab.value}
                        aria-label={tabAriaLabel(tab, pendingPromotions)}
                        className="min-w-0 flex-1 px-1"
                        data-testid={`inspector-tab-${tab.value}`}
                      />
                    }
                  >
                    <tab.icon className="size-4" />
                    {tab.value === 'memory' && pendingPromotions > 0 ? (
                      <MemoryTabBadge count={pendingPromotions} />
                    ) : null}
                  </TooltipTrigger>
                  <TooltipContent side="bottom">
                    {tabTooltip(tab, pendingPromotions)}
                  </TooltipContent>
                </Tooltip>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col px-2.5 pt-3 pb-10">
          {activeTab.value === 'memory' && agent ? <InstructionsSection agent={agent} /> : null}
          {activeTab.value === 'settings' && thread ? (
            <ThreadSettingsPanel thread={thread} />
          ) : null}
          {activeTab.value === 'memory' && agent ? <MemoryPane agent={agent} /> : null}
          {activeTab.value === 'requests' ? <RawRequestsPane /> : null}
          {activeTab.value === 'inspector' && agent ? <InspectorPane agent={agent} /> : null}
          {activeTab.value === 'graph' && agent ? <GraphTracePane agent={agent} /> : null}
          {activeTab.value === 'files' ? <FilesPane /> : null}
        </div>
      </ScrollArea>
    </aside>
  );
}
