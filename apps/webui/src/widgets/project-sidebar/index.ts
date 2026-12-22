export { migrateLegacySectionId, useAccordionStore } from './model/accordion.store';
export {
  archiveViewLabel,
  filterByArchiveView,
  matchesArchiveView,
  normalizeArchiveView,
  SIDEBAR_ARCHIVE_VIEW_DEFAULT,
  type SidebarArchiveView,
  useArchiveView,
} from './model/archive-view.store';
export {
  type SectionSignal,
  type SectionSignals,
  useSectionSignals,
} from './model/section-signals';
export { useFindInFilesHotkey } from './model/use-find-in-files-hotkey';
export { type SectionDragProps, useSectionDnd } from './model/use-section-dnd';
export { ArchiveViewToggle } from './ui/archive-view-toggle';
export { ProjectSidebar } from './ui/project-sidebar.tsx';
export { type SectionPartsContext, sectionParts } from './ui/section-parts';
export type { SectionParts } from './ui/section-rail';
export { SectionLiveDot, SectionSignalBadge } from './ui/section-signal';
export { SECTION_META, type SidebarSectionId } from './ui/sections-meta';
export { SidebarSectionsConfig } from './ui/sidebar-sections-config';
export { SidebarSectionsVisibility } from './ui/sidebar-sections-visibility';
