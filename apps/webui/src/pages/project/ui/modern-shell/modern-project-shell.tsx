import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';
import { useDeskStore } from '@/features/desk';
import { EvalOverlays } from '@/features/eval-bench';
import { useOrgStore } from '@/features/switch-org/org-context';
import { orgColorHex } from '@/shared/lib/org-color';
import { useMacTitlebarMode } from '@/shared/lib/use-mac-titlebar';
import { Resizer } from '@/shared/ui/resizer';
import { useSidebar } from '@/shared/ui/sidebar';
import { ModernIdeLayoutView } from './modern-ide-layout-view';
import { ModernRail } from './modern-rail';
import { ModernTopbar } from './modern-topbar';

export function ModernProjectShell({
  shellRef,
  sidebarWidth,
  sidebarDragging,
  sidebarLabeled,
  onSidebarResizeStart,
  hasTabs,
  hasActiveTab,
  inspectorOpen,
  inspectorWidth,
  inspector,
  inspectorDragging,
  onInspectorResizeStart,
  emptyDesk,
  orgId,
}: {
  shellRef: RefObject<HTMLDivElement | null>;
  sidebarWidth: number;
  sidebarDragging: boolean;
  sidebarLabeled: boolean;
  onSidebarResizeStart: (event: ReactMouseEvent) => void;
  hasTabs: boolean;
  hasActiveTab: boolean;
  inspectorOpen: boolean;
  inspectorWidth: number;
  inspector: ReactNode;
  inspectorDragging: boolean;
  onInspectorResizeStart: (event: ReactMouseEvent) => void;
  emptyDesk: ReactNode;
  orgId: string | null;
}) {
  const { open: sidebarOpen } = useSidebar();
  const { orgs } = useOrgStore();
  const org = orgId ? orgs.find((entry) => entry.orgId === orgId) : null;
  useMacTitlebarMode('modern');
  return (
    <div
      ref={shellRef}
      className="modern-shell"
      data-testid="project-shell"
      data-shell-ui="modern"
      data-sidebar-layout={sidebarLabeled ? 'labeled' : 'compact'}
      data-sidebar-open={sidebarOpen ? 'true' : 'false'}
      style={
        {
          '--modern-sidebar-w': `${sidebarWidth}px`,
          '--modern-org-color': orgColorHex(orgId ?? '', org?.color ?? null),
        } as CSSProperties
      }
    >
      <ModernTopbar
        hasActiveTab={hasActiveTab}
        inspectorOpen={inspectorOpen}
        onToggleInspector={() => useDeskStore.getState().toggleInspector()}
      />
      <div className="modern-body">
        <ModernRail
          width={sidebarWidth}
          dragging={sidebarDragging}
          labeled={sidebarLabeled}
          onResizeStart={onSidebarResizeStart}
        />
        <main className="modern-island modern-main" data-tour="workspace" data-testid="modern-main">
          {hasTabs ? <ModernIdeLayoutView /> : emptyDesk}
        </main>
        {inspector ? (
          <>
            <Resizer
              label="Resize inspector"
              testId="inspector-split-resize"
              dragging={inspectorDragging}
              onResizeStart={onInspectorResizeStart}
            />
            <aside
              className="modern-island modern-inspector"
              style={{ width: inspectorWidth }}
              aria-label="Inspector"
            >
              {inspector}
            </aside>
          </>
        ) : null}
      </div>
      <EvalOverlays />
    </div>
  );
}
