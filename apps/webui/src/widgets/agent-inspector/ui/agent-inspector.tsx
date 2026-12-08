import {
  ArrowLeftRightIcon,
  BrainIcon,
  FolderIcon,
  type LucideIcon,
  ScanSearchIcon,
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
import { ScrollArea } from '@/shared/ui/scroll-area';
import { Tabs, TabsList, TabsTrigger } from '@/shared/ui/tabs';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/shared/ui/tooltip';
import { FilesPane } from './files-pane';
import { InspectorPane } from './inspector-pane';
import { InspectorSummary } from './inspector-summary';
import { MemoryPane } from './memory-pane';
import { RawRequestsPane } from './raw-requests-pane';

const TABS: ReadonlyArray<{ value: InspectorTab; label: string; icon: LucideIcon }> = [
  { value: 'inspector', label: 'Inspector', icon: ScanSearchIcon },
  { value: 'files', label: 'Files', icon: FolderIcon },
  { value: 'memory', label: 'Memory', icon: BrainIcon },
  { value: 'requests', label: 'Requests', icon: ArrowLeftRightIcon },
];

export function AgentInspector({ width }: { width: number }) {
  const agent = useSelectedAgent();
  const inspectorTab = useDeskStore((state) => state.inspectorTab);
  const thread = useSelectedThread();
  const entries = useThreadEvents(thread?.id ?? null).length;
  const streaming = useSessionStore(
    (state) => thread !== null && Boolean(state.activeRuns[thread.id]),
  );
  const waiting = useThreadWaiting(thread?.id ?? null);
  if (!agent) {
    return null;
  }
  return (
    <aside
      className="flex h-svh shrink-0 flex-col bg-background"
      style={{ width }}
      data-testid="agent-inspector"
    >
      <header className="shrink-0">
        <div className="px-2.5 pt-3 pb-4">
          <InspectorSummary
            agent={agent}
            thread={thread}
            entries={entries}
            streaming={streaming}
            waiting={waiting}
          />
        </div>
        <div className="flex items-center px-2.5">
          <Tabs
            value={inspectorTab}
            className="w-full gap-0"
            onValueChange={(value) => {
              const next = TABS.find((tab) => tab.value === value);
              if (next) {
                useDeskStore.getState().setInspectorTab(next.value);
              }
            }}
          >
            <TabsList aria-label="Inspector tabs" className="h-7 w-full">
              {TABS.map((tab) => (
                <Tooltip key={tab.value}>
                  <TooltipTrigger
                    render={
                      <TabsTrigger
                        value={tab.value}
                        aria-label={tab.label}
                        className="min-w-0 flex-1 px-1"
                        data-testid={`inspector-tab-${tab.value}`}
                      />
                    }
                  >
                    <tab.icon className="size-4" />
                  </TooltipTrigger>
                  <TooltipContent side="bottom">{tab.label}</TooltipContent>
                </Tooltip>
              ))}
            </TabsList>
          </Tabs>
        </div>
      </header>
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col px-2.5 pt-3 pb-10">
          {inspectorTab === 'memory' && <MemoryPane agent={agent} />}
          {inspectorTab === 'requests' && <RawRequestsPane />}
          {inspectorTab === 'inspector' && <InspectorPane agent={agent} />}
          {inspectorTab === 'files' && <FilesPane />}
        </div>
      </ScrollArea>
    </aside>
  );
}
