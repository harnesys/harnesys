import { type MouseEvent as ReactMouseEvent, useState } from 'react';
import { OrgHeader } from '@/features/switch-org';
import { cn } from '@/shared/lib/utils';
import { Resizer } from '@/shared/ui/resizer';
import { useSidebar } from '@/shared/ui/sidebar';
import { AssistantChatToggle } from '@/widgets/assistant-chat';
import {
  type SectionParts,
  type SidebarSectionId,
  useAccordionStore,
  useSectionDnd,
  useSectionSignals,
} from '@/widgets/project-sidebar';
import {
  isRailSectionId,
  loadRailSection,
  resolveActiveRailSection,
  saveRailSection,
} from '../model/rail-selection';
import { useRailParts } from '../model/use-rail-parts';
import { RailFooter } from './rail-footer';
import { RailNavButton } from './rail-nav';
import { RailSectionPanel } from './rail-section-panel';

export function ProjectRail({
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

  return (
    <div className="flex h-full min-h-0 shrink-0" data-testid="project-rail">
      <aside
        className={cn(
          'flex shrink-0 flex-col border-sidebar-border/70 border-r bg-sidebar text-sidebar-foreground',
          labeled ? 'w-20' : 'w-11',
        )}
        data-testid="project-rail-bar"
      >
        <div className="mb-0.5 flex h-10 shrink-0 items-center justify-center">
          <OrgHeader compact avatarClassName="size-6.5 text-xs" />
        </div>
        <div className="flex shrink-0 items-center justify-center">
          <AssistantChatToggle />
        </div>
        <div aria-hidden className="mx-auto my-2 h-px w-6 shrink-0 bg-sidebar-border" />
        <nav
          aria-label="Sections"
          className={cn(
            'no-scrollbar flex min-h-0 flex-1 flex-col items-center overflow-y-auto px-1 pb-2',
            labeled ? 'gap-1' : 'gap-2',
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
        <RailFooter labeled={labeled} />
      </aside>
      {open && activeId && activeParts ? (
        <>
          <RailSectionPanel
            id={activeId}
            parts={activeParts}
            signal={signals[activeId]}
            width={width}
          />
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
