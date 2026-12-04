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
import { FilesPane } from './files-pane';
import { InspectorPane } from './inspector-pane';
import { InspectorSummary } from './inspector-summary';
import { MemoryPane } from './memory-pane';
import { RawRequestsPane } from './raw-requests-pane';

const TABS: ReadonlyArray<{ value: InspectorTab; label: string }> = [
  { value: 'inspector', label: 'Inspector' },
  { value: 'files', label: 'Files' },
  { value: 'memory', label: 'Memory' },
  { value: 'requests', label: 'Requests' },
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
      className="flex h-svh shrink-0 flex-col self-stretch bg-background"
      style={{ width }}
      data-testid="agent-inspector"
    >
      <header className="shrink-0">
        <div className="flex h-10 items-center px-2.5">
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
                <TabsTrigger
                  key={tab.value}
                  value={tab.value}
                  className="min-w-0 flex-1 px-1 text-[11px]"
                  data-testid={`inspector-tab-${tab.value}`}
                >
                  {tab.label}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
        </div>
        <div className="px-2.5 pt-3">
          <InspectorSummary
            agent={agent}
            thread={thread}
            entries={entries}
            streaming={streaming}
            waiting={waiting}
          />
        </div>
      </header>
      <ScrollArea className="mt-2 min-h-0 flex-1">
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
