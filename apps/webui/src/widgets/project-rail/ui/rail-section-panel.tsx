import { ScrollArea } from '@/shared/ui/scroll-area';
import { StatusDot } from '@/shared/ui/status-dot';
import {
  ArchiveViewToggle,
  isSidebarArchiveSection,
  SECTION_META,
  type SectionParts,
  type SectionSignal,
  type SidebarSectionId,
} from '@/widgets/project-sidebar';

export function RailSectionPanel({
  id,
  parts,
  signal,
}: {
  id: SidebarSectionId;
  parts: SectionParts;
  signal?: SectionSignal;
}) {
  const label = SECTION_META[id].label;
  const archiveSection = isSidebarArchiveSection(id) ? id : null;
  return (
    <section
      aria-label={label}
      data-testid={`rail-panel-${id}`}
      className="flex min-h-0 w-full flex-1 flex-col text-sidebar-foreground"
    >
      <header className="flex h-10 shrink-0 items-center gap-2 pr-2 pl-3">
        <span className="flex size-4 shrink-0 items-center justify-center text-sidebar-foreground/60 [&>svg]:size-4">
          {parts.icon}
        </span>
        <span className="min-w-0 truncate font-medium text-[13px]">{parts.title}</span>
        {signal?.live ? <StatusDot tone="live" label="Working now" /> : null}
        {parts.badge ? (
          <span className="flex shrink-0 items-center gap-1">{parts.badge}</span>
        ) : null}
        {parts.actions ? (
          <span className="ml-auto flex shrink-0 items-center gap-1">{parts.actions}</span>
        ) : null}
      </header>
      {parts.fill ? (
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden px-2 pb-2"
          data-testid={`rail-panel-content-${id}`}
        >
          {parts.content}
        </div>
      ) : (
        <ScrollArea
          className="min-h-0 flex-1"
          horizontal={parts.horizontalScroll}
          data-testid={`rail-panel-content-${id}`}
        >
          <div className="px-2 pb-2">{parts.content}</div>
        </ScrollArea>
      )}
      {archiveSection ? (
        <footer className="shrink-0 p-2" data-testid="rail-panel-footer">
          <ArchiveViewToggle section={archiveSection} />
        </footer>
      ) : null}
    </section>
  );
}
