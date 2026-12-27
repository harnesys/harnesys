import type { HostView } from '@harnesys/contracts';
import type { HostSheetTab } from './host-sheet-tab';

export interface HostCardHandlers {
  onOpen: (host: HostView, tab?: HostSheetTab) => void;
  onEdit: (host: HostView) => void;
  onCheck: (host: HostView) => void;
  onRemove: (host: HostView) => void;
  onDisconnect: (host: HostView) => void;
  onReconnect: (host: HostView) => void;
  onRotate: (host: HostView) => void;
  onLeave: (host: HostView) => void;
  onTerminal: (host: HostView) => void;
  onFiles: (host: HostView) => void;
  onMakeFleetNode: (host: HostView) => void;
  onUpdateWorker: (host: HostView) => void;
  onRestartWorker: (host: HostView) => void;
  onUninstallWorker: (host: HostView) => void;
  onOpenLogs: (host: HostView) => void;
  onAttachConnection: (host: HostView) => void;
}
