import { CheckIcon, ChevronDownIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { type IdeTab, useIdeStore, useIdeTabNavigation, useIdeTabs } from '@/features/ide';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { TabActivityDot, TabIcon, useTabLabel } from './tab-meta';

export function MobileTabSwitcher({ groupId }: { groupId: string | null }) {
  const workspace = useIdeTabs();
  const { selectTab, closeTab } = useIdeTabNavigation();
  const { openDesk } = useStudioNavigation();
  const [open, setOpen] = useState(false);
  const group = groupId ? workspace.groups.find((entry) => entry.id === groupId) : null;
  const tabs = group
    ? group.tabIds
        .map((id) => workspace.tabs.find((tab) => tab.id === id))
        .filter((tab): tab is IdeTab => Boolean(tab))
    : workspace.tabs;
  const activeId = group?.activeId ?? workspace.activeId;
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0] ?? null;
  const closeAll = () => {
    useIdeStore.getState().closeAll();
    openDesk();
    setOpen(false);
  };
  return (
    <>
      <button
        type="button"
        data-testid="mobile-tab-switcher"
        aria-label="Switch tab"
        aria-haspopup="dialog"
        className="flex h-8 w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground active:bg-muted"
        onClick={() => setOpen(true)}
      >
        {activeTab ? (
          <>
            <span
              data-tab-icon=""
              className="flex size-[18px] shrink-0 items-center justify-center"
            >
              <TabIcon tab={activeTab} />
            </span>
            <TabActivityDot tab={activeTab} />
            <TabLabel tab={activeTab} className="flex-1 text-left font-medium text-[13px]" />
          </>
        ) : (
          <span className="min-w-0 flex-1 truncate text-left text-[13px]">Desk</span>
        )}
        <ChevronDownIcon className="size-3.5 shrink-0 opacity-60" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent
          side="bottom"
          showCloseButton={false}
          className="max-h-[70vh] gap-0 rounded-t-xl p-0"
          data-testid="mobile-tab-sheet"
        >
          <SheetHeader className="flex-row items-center justify-between gap-2 border-b px-4 py-3">
            <SheetTitle className="text-sm">Tabs</SheetTitle>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className="text-muted-foreground"
              disabled={tabs.length === 0}
              onClick={closeAll}
            >
              Close all
            </Button>
          </SheetHeader>
          <div className="min-h-0 flex-1 overflow-y-auto p-2">
            {tabs.length === 0 ? (
              <p className="px-2 py-6 text-center text-muted-foreground text-xs">No open tabs</p>
            ) : (
              <div className="flex flex-col gap-0.5">
                {tabs.map((tab) => (
                  <MobileTabRow
                    key={tab.id}
                    tab={tab}
                    active={tab.id === activeTab?.id}
                    onSelect={() => {
                      selectTab(tab);
                      setOpen(false);
                    }}
                    onClose={() => {
                      closeTab(tab.id);
                    }}
                  />
                ))}
              </div>
            )}
          </div>
        </SheetContent>
      </Sheet>
    </>
  );
}

function MobileTabRow({
  tab,
  active,
  onSelect,
  onClose,
}: {
  tab: IdeTab;
  active: boolean;
  onSelect: () => void;
  onClose: () => void;
}) {
  return (
    <div
      data-testid={`mobile-tab-row-${tab.id}`}
      data-selected={active ? 'true' : 'false'}
      className={cn(
        'flex items-center gap-1 rounded-lg pr-1 transition-colors',
        active ? 'bg-muted text-foreground' : 'text-muted-foreground hover:bg-muted/50',
      )}
    >
      <button
        type="button"
        className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2.5 text-left"
        onClick={onSelect}
      >
        <span className="flex size-4 shrink-0 items-center justify-center">
          <TabIcon tab={tab} />
        </span>
        <TabActivityDot tab={tab} />
        <TabLabel tab={tab} className="flex-1 text-[13px]" />
        {active ? <CheckIcon className="size-3.5 shrink-0 text-foreground" /> : null}
      </button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="size-7 shrink-0 text-muted-foreground"
        aria-label="Close tab"
        title="Close tab"
        onClick={(event) => {
          event.stopPropagation();
          onClose();
        }}
      >
        <XIcon className="size-3.5" />
      </Button>
    </div>
  );
}

function TabLabel({ tab, className }: { tab: IdeTab; className?: string }) {
  const label = useTabLabel(tab);
  return <span className={cn('min-w-0 truncate', className)}>{label}</span>;
}
