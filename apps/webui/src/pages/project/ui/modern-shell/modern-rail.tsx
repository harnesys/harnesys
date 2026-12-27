import { XIcon } from 'lucide-react';
import { type MouseEvent as ReactMouseEvent, useState } from 'react';
import { OrgHeader } from '@/features/switch-org';
import { cn } from '@/shared/lib/utils';
import { Resizer } from '@/shared/ui/resizer';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/shared/ui/sheet';
import { useSidebar } from '@/shared/ui/sidebar';
import {
  isRailSectionId,
  loadRailSection,
  resolveActiveRailSection,
  saveRailSection,
} from '@/widgets/project-rail/model/rail-selection';
import { useRailParts } from '@/widgets/project-rail/model/use-rail-parts';
import { RailFooter } from '@/widgets/project-rail/ui/rail-footer';
import { RailNavButton } from '@/widgets/project-rail/ui/rail-nav';
import { RailSectionPanel } from '@/widgets/project-rail/ui/rail-section-panel';
import {
  type SectionParts,
  type SidebarSectionId,
  SidebarSectionsVisibility,
  useAccordionStore,
  useSectionDnd,
  useSectionSignals,
} from '@/widgets/project-sidebar';

export function ModernRail({
  width,
  dragging,
  labeled,
  onResizeStart,
}: {
  width: number;
  dragging: boolean;
  labeled: boolean;
  onResizeStart: (event: ReactMouseEvent) => void;
}) {
  const { open, setOpen, isMobile, openMobile, setOpenMobile } = useSidebar();
  const partsFor = useRailParts(isMobile ? () => setOpenMobile(false) : undefined);
  const order = useAccordionStore((state) => state.order);
  const hidden = useAccordionStore((state) => state.hidden);
  const { draggingId, dropHintFor, headerProps } = useSectionDnd();
  const [selected, setSelected] = useState<SidebarSectionId | null>(loadRailSection);

  const visible: SidebarSectionId[] = [];
  for (const id of order) {
    if (isRailSectionId(id) && !hidden[id]) {
      visible.push(id);
    }
  }
  const signals = useSectionSignals(visible);
  const activeId = resolveActiveRailSection(visible, selected);
  const select = (id: SidebarSectionId) => {
    setSelected(id);
    saveRailSection(id);
    if (isMobile) {
      setOpenMobile(true);
    } else {
      setOpen(true);
    }
  };
  const activeParts: SectionParts | null = activeId ? partsFor(activeId) : null;
  const panelOpen = isMobile
    ? openMobile && activeId !== null && activeParts !== null
    : open && activeId !== null && activeParts !== null;
  const nav = (
    <nav
      aria-label="Sections"
      className={cn(
        'modern-rail-nav flex shrink-0 flex-col items-center',
        labeled ? 'gap-1.5' : 'gap-1.5',
      )}
    >
      {visible.map((id) => {
        const parts = partsFor(id);
        const reorderable = visible.length > 1;
        return (
          <RailNavButton
            key={id}
            id={id}
            icon={parts.icon}
            signal={signals[id]}
            active={id === activeId}
            labeled={labeled}
            onSelect={() => select(id)}
            dragProps={reorderable ? headerProps(id) : undefined}
            dragging={draggingId === id}
            dropHint={reorderable ? dropHintFor(id) : null}
          />
        );
      })}
    </nav>
  );
  const railContent = (
    <div className="no-scrollbar flex min-h-0 w-full flex-1 flex-col items-center gap-3 overflow-y-auto py-1">
      <div className="flex shrink-0 flex-col items-center gap-1.5">
        {nav}
        <SidebarSectionsVisibility className="size-7 justify-center p-0" />
      </div>
      <RailFooter assistant labeled={labeled} />
    </div>
  );

  if (isMobile) {
    return (
      <div data-testid="project-sidebar" data-mobile="true">
        <Sheet open={openMobile} onOpenChange={setOpenMobile}>
          <SheetContent
            side="left"
            showCloseButton={false}
            className="w-[min(400px,94vw)]! max-w-none! flex-col! gap-0! border-sidebar-border/70 border-r bg-[color-mix(in_oklab,var(--sidebar)_78%,transparent)]! p-0! text-sidebar-foreground shadow-2xl backdrop-blur-2xl"
          >
            <SheetHeader className="sr-only">
              <SheetTitle>Navigation</SheetTitle>
              <SheetDescription>Switch between workspace sections.</SheetDescription>
            </SheetHeader>
            <div
              className="flex h-12 shrink-0 items-center gap-2 border-sidebar-border/60 border-b pr-3"
              style={{ paddingLeft: labeled ? 20 : 10 }}
            >
              <OrgHeader topbar className="min-w-0 flex-1" />
              <button
                type="button"
                title="Close navigation"
                aria-label="Close navigation"
                onClick={() => setOpenMobile(false)}
                className="inline-flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-sidebar-ring"
              >
                <XIcon className="size-4" />
              </button>
            </div>
            <div className="flex min-h-0 flex-1 flex-row">
              <aside
                className={cn(
                  'flex h-full shrink-0 flex-col border-sidebar-border/60 border-r bg-transparent',
                  labeled ? 'w-[68px]' : 'w-12',
                )}
                data-testid="project-rail-bar"
              >
                {railContent}
              </aside>
              {panelOpen && activeId && activeParts ? (
                <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                  <RailSectionPanel id={activeId} parts={activeParts} signal={signals[activeId]} />
                </div>
              ) : null}
            </div>
          </SheetContent>
        </Sheet>
      </div>
    );
  }

  return (
    <div
      className="modern-rail-wrap"
      data-tour="sidebar"
      data-testid="project-sidebar"
      data-panel-open={panelOpen ? 'true' : 'false'}
    >
      <aside className="modern-rail" data-testid="project-rail-bar">
        {railContent}
      </aside>
      {panelOpen && activeId && activeParts ? (
        <>
          <div className="modern-island modern-sidebar-island" style={{ width }}>
            <RailSectionPanel id={activeId} parts={activeParts} signal={signals[activeId]} />
          </div>
          <Resizer
            label="Resize sidebar"
            testId="rail-sidebar-resize"
            dragging={dragging}
            onResizeStart={onResizeStart}
          />
        </>
      ) : null}
    </div>
  );
}
