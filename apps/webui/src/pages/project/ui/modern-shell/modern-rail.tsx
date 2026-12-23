import { type MouseEvent as ReactMouseEvent, useState } from 'react';
import { Resizer } from '@/shared/ui/resizer';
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
  const partsFor = useRailParts();
  const order = useAccordionStore((state) => state.order);
  const hidden = useAccordionStore((state) => state.hidden);
  const { draggingId, dropHintFor, headerProps } = useSectionDnd();
  const [selected, setSelected] = useState<SidebarSectionId | null>(loadRailSection);
  const { open, setOpen } = useSidebar();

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
    setOpen(true);
  };
  const activeParts: SectionParts | null = activeId ? partsFor(activeId) : null;
  const panelOpen = open && activeId !== null && activeParts !== null;

  return (
    <div
      className="modern-rail-wrap"
      data-tour="sidebar"
      data-testid="project-rail"
      data-panel-open={panelOpen ? 'true' : 'false'}
    >
      <aside className="modern-rail" data-testid="project-rail-bar">
        <nav aria-label="Sections" className="modern-rail-nav">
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
        <RailFooter assistant labeled={labeled} />
      </aside>
      {panelOpen && activeId && activeParts ? (
        <>
          <div className="modern-island modern-sidebar-island" style={{ width }}>
            <RailSectionPanel
              id={activeId}
              parts={activeParts}
              signal={signals[activeId]}
              width={width}
              fill
            />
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
