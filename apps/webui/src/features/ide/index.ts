export type { OpenAttachmentInput } from './model/ide.store';
export {
  firstGroupOfLayout,
  type IdeGroup,
  type IdeSplitNode,
  type IdeSplitOrientation,
  type IdeSplitSide,
  type IdeTab,
  type IdeTabKind,
  type IdeWorkspaceState,
  ideTabId,
  lastGroupOfLayout,
  useIdeGroup,
  useIdeStore,
  useIdeTabs,
} from './model/ide.store';
export { fileTabFromTarget, fileTabId } from './model/ide-file-tab';
export { workspaceFromPersisted } from './model/ide-persist';
export { afterProjectRemoved, useIdeSync } from './model/ide-sync';
export { useFileLinkComponents } from './model/markdown-file-link';
export {
  openFile,
  pathForFileRef,
  pathForIdeTab,
  useOpenFile,
  useOpenIdeTab,
  useOpenNewTerminal,
  useOpenSpawnTab,
  useOpenTerminalTab,
  useOpenThreadTab,
} from './model/open-ide';
export {
  isValidPreviewPort,
  PREVIEW_PORT_MAX,
  PREVIEW_PORT_MIN,
} from './model/preview-port';
export { remappedPathAfterMove, rememberProjectMoves } from './model/recent-path-moves';
export { useIdeTabNavigation } from './model/use-ide-tab-navigation';
