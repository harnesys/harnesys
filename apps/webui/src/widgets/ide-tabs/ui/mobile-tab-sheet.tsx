import { CheckIcon, XIcon } from 'lucide-react';
import { type IdeTab, useIdeStore, useIdeTabNavigation, useIdeTabs } from '@/features/ide';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Sheet, SheetContent, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { useMobileTabSheetStore } from '../model/mobile-tab-sheet.store';
import { TabActivityDot, TabIcon, useTabLabel } from './tab-meta';

export function MobileTabSheet() {
  const open = useMobileTabSheetStore((state) => state.open);
  const setOpen = useMobileTabSheetStore((state) => state.setOpen);
  const workspace = useIdeTabs();
  const { selectTab, closeTab } = useIdeTabNavigation();
  const activeGroupId = workspace.activeGroupId ?? workspace.groups[0]?.id ?? null;
  const group = activeGroupId
    ? workspace.groups.find((entry) => entry.id === activeGroupId)
    : undefined;
  const tabs = group
    ? group.tabIds
        .map((id) => workspace.tabs.find((tab) => tab.id === id))
        .filter((tab): tab is IdeTab => Boolean(tab))
    : workspace.tabs;
  const activeId = group?.activeId ?? workspace.activeId;
  const activeTab = tabs.find((tab) => tab.id === activeId) ?? tabs[0] ?? null;
  const closeAll = () => {
    useIdeStore.getState().closeAll();
    setOpen(false);
  };
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent
        side="bottom"
        showCloseButton={false}
        className="max-h-[70vh] gap-0 rounded-t-xl p-0"
        data-testid="mobile-tab-sheet"
      >
        <SheetHeader className="flex-row items-center justify-between gap-2 border-b px-4 py-3">
          <SheetTitle className="text-sm">Pages</SheetTitle>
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
                  onClose={() => closeTab(tab.id)}
                />
              ))}
            </div>
          )}
        </div>
      </SheetContent>
    </Sheet>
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
