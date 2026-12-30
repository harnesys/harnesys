import { PanelRightIcon, XIcon } from 'lucide-react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, ReactNode, RefObject } from 'react';
import { useDeskStore } from '@/features/desk';
import { EvalOverlays } from '@/features/eval-bench';
import { useOrgStore } from '@/features/switch-org/org-context';
import { orgBackgroundPalette } from '@/shared/lib/org-background';
import { orgColorHex } from '@/shared/lib/org-color';
import { useDesktopTitlebarMode } from '@/shared/lib/use-desktop-titlebar';
import { Button } from '@/shared/ui/button';
import { PageHeaderChromeProvider } from '@/shared/ui/page-header-chrome';
import { Resizer } from '@/shared/ui/resizer';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { SidebarTrigger, useSidebar } from '@/shared/ui/sidebar';
import { MobileTabSheet, useMobileTabSheetStore } from '@/widgets/ide-tabs';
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
  supportsInspector,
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
  supportsInspector: boolean;
  inspectorOpen: boolean;
  inspectorWidth: number;
  inspector: ReactNode;
  inspectorDragging: boolean;
  onInspectorResizeStart: (event: ReactMouseEvent) => void;
  emptyDesk: ReactNode;
  orgId: string | null;
}) {
  const { open: sidebarOpen, openMobile, isMobile } = useSidebar();
  const { orgs } = useOrgStore();
  const org = orgId ? orgs.find((entry) => entry.orgId === orgId) : null;
  const orgColor = orgColorHex(orgId ?? '', org?.color ?? null);
  const palette = orgBackgroundPalette(orgColor);
  const sidebarExpanded = isMobile ? openMobile : sidebarOpen;
  const desktopInspector = Boolean(inspector) && !isMobile;
  const inspectorVisible = supportsInspector && inspectorOpen;
  useDesktopTitlebarMode('modern');
  const mobileChrome = isMobile
    ? {
        leading: <SidebarTrigger className="text-muted-foreground" />,
        onTitleClick: () => useMobileTabSheetStore.getState().setOpen(true),
        trailing: (
          <MobileInspectorToggle
            supportsInspector={supportsInspector}
            inspectorVisible={inspectorVisible}
          />
        ),
      }
    : null;
  return (
    <PageHeaderChromeProvider value={mobileChrome}>
      <div
        ref={shellRef}
        className="modern-shell"
        data-testid="project-shell"
        data-shell-ui="modern"
        data-sidebar-layout={sidebarLabeled ? 'labeled' : 'compact'}
        data-sidebar-open={sidebarExpanded ? 'true' : 'false'}
        style={
          {
            '--modern-sidebar-w': `${sidebarWidth}px`,
            '--modern-tabbar-right-offset': desktopInspector
              ? `calc(${inspectorWidth}px + var(--modern-gutter))`
              : '0px',
            '--modern-tabbar-actions-pad': desktopInspector ? '0px' : '62px',
            '--modern-org-color': orgColor,
            '--modern-glow-primary': palette.primary,
            '--modern-glow-secondary': palette.secondary,
            '--modern-glow-accent': palette.accent,
            '--modern-glow-neutral': palette.neutral,
          } as CSSProperties
        }
      >
        {isMobile ? null : (
          <ModernTopbar
            supportsInspector={supportsInspector}
            inspectorVisible={inspectorVisible}
            onToggleInspector={() => useDeskStore.getState().toggleInspector()}
          />
        )}
        <div className="modern-body">
          <ModernRail
            width={sidebarWidth}
            dragging={sidebarDragging}
            labeled={sidebarLabeled}
            onResizeStart={onSidebarResizeStart}
          />
          <main
            className="modern-island modern-main"
            data-tour="workspace"
            data-testid="modern-main"
          >
            {hasTabs ? <ModernIdeLayoutView /> : emptyDesk}
          </main>
          {inspector && isMobile ? (
            <MobileInspectorDrawer
              open
              onOpenChange={(open) => useDeskStore.getState().setInspectorOpen(open)}
            >
              {inspector}
            </MobileInspectorDrawer>
          ) : null}
          {inspector && !isMobile ? (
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
        <MobileTabSheet />
      </div>
    </PageHeaderChromeProvider>
  );
}

function MobileInspectorToggle({
  supportsInspector,
  inspectorVisible,
}: {
  supportsInspector: boolean;
  inspectorVisible: boolean;
}) {
  if (!supportsInspector) {
    return null;
  }
  return (
    <Button
      variant="ghost"
      size="icon-sm"
      data-testid="toggle-inspector"
      title={inspectorVisible ? 'Hide inspector' : 'Show inspector'}
      aria-pressed={inspectorVisible}
      className={inspectorVisible ? 'bg-muted text-foreground' : 'text-muted-foreground'}
      onClick={() => useDeskStore.getState().toggleInspector()}
    >
      <PanelRightIcon />
      <span className="sr-only">{inspectorVisible ? 'Hide inspector' : 'Show inspector'}</span>
    </Button>
  );
}

function MobileInspectorDrawer({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: ReactNode;
}) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        showCloseButton={false}
        className="gap-0 p-0"
        style={{ width: '100vw', maxWidth: '100vw' }}
        data-testid="inspector-drawer"
      >
        <div className="flex h-full min-h-0 flex-col">
          <div className="flex h-11 shrink-0 items-center justify-between gap-2 border-b px-3">
            <span className="font-medium text-sm">Inspector</span>
            <Button
              variant="ghost"
              size="icon-sm"
              title="Close inspector"
              aria-label="Close inspector"
              onClick={() => onOpenChange(false)}
            >
              <XIcon />
            </Button>
          </div>
          <div className="min-h-0 flex-1 overflow-hidden [&>aside]:h-full! [&>aside]:w-full!">
            {children}
          </div>
        </div>
      </SheetContent>
    </Sheet>
  );
}
