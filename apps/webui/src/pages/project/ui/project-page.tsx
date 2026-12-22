import { useQueryClient } from '@tanstack/react-query';
import { PanelRightIcon, XIcon } from 'lucide-react';
import {
  type CSSProperties,
  lazy,
  type MouseEvent as ReactMouseEvent,
  Suspense,
  useEffect,
  useRef,
} from 'react';
import { Navigate, useParams } from 'react-router';
import { DESK_QUERY_KEY, useDeskStore } from '@/features/desk';
import { EvalOverlays } from '@/features/eval-bench';
import {
  type IdeTab,
  useIdeStore,
  useIdeSync,
  useIdeTabNavigation,
  useIdeTabs,
} from '@/features/ide';
import { ensureStarterBoard } from '@/features/onboarding/model/starter-board';
import { WorkflowInspectorHost, WorkflowInspectorProvider } from '@/features/workflows/common';
import { useStudioLocation } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { studioPath } from '@/shared/config/routes';
import { useIsMobile } from '@/shared/lib/use-mobile';
import { cn } from '@/shared/lib/utils';
import { useShortcut } from '@/shared/services/shortcuts';
import { AppBackground } from '@/shared/ui/app-background';
import { Button } from '@/shared/ui/button';
import { Resizer } from '@/shared/ui/resizer';
import { Sheet, SheetContent } from '@/shared/ui/sheet';
import { SidebarInset, SidebarProvider, SidebarTrigger } from '@/shared/ui/sidebar';
import { useTheme } from '@/shared/ui/theme-provider';
import { AgentInspector } from '@/widgets/agent-inspector';
import { FileInspector } from '@/widgets/file-inspector';
import { IdeHome } from '@/widgets/ide-home';
import { PreviewInspector } from '@/widgets/preview-pane';
import { ProjectRail } from '@/widgets/project-rail';
import { ProjectSidebar, useFindInFilesHotkey } from '@/widgets/project-sidebar';
import { useInspectorWidth } from '../model/inspector-width';
import { useSidebarWidth } from '../model/sidebar-width';
import { IdeLayoutView } from './ide-layout-view';
import { ModernProjectShell } from './modern-shell/modern-project-shell';

const DashboardInspector = lazy(() =>
  import('@/widgets/dashboard-inspector').then((module) => ({
    default: module.DashboardInspector,
  })),
);
const EvalInspector = lazy(() =>
  import('@/widgets/eval-inspector').then((module) => ({
    default: module.EvalInspector,
  })),
);
export function ProjectPage() {
  const { width: sidebarWidth, dragging: sidebarDragging, onResizeStart } = useSidebarWidth();
  const { sidebarLayout, shellUi } = useTheme();
  const isMobile = useIsMobile();
  const railMode = !isMobile;
  const sidebarLabeled = sidebarLayout === 'labeled';
  const modernShell = shellUi === 'modern' && !isMobile;
  return (
    <SidebarProvider
      style={{ '--sidebar-width': `${sidebarWidth}px` } as CSSProperties}
      data-sidebar-resizing={sidebarDragging}
      className="h-svh overflow-hidden"
    >
      <ProjectShell
        onSidebarResizeStart={onResizeStart}
        sidebarWidth={sidebarWidth}
        sidebarDragging={sidebarDragging}
        railMode={railMode}
        sidebarLabeled={sidebarLabeled}
        modernShell={modernShell}
      />
    </SidebarProvider>
  );
}
function InspectorFallback({
  activeTab,
  orgId,
  width,
}: {
  activeTab: IdeTab;
  orgId: string | null;
  width?: number;
}): React.ReactNode {
  if (activeTab.kind === 'dashboard' && orgId) {
    return (
      <Suspense fallback={null}>
        <DashboardInspector width={width} orgId={orgId} dashboardId={activeTab.dashboardId ?? ''} />
      </Suspense>
    );
  }
  if (activeTab.kind === 'eval' && orgId) {
    return (
      <Suspense fallback={null}>
        <EvalInspector width={width} orgId={orgId} benchId={activeTab.benchId ?? ''} />
      </Suspense>
    );
  }
  if (activeTab.kind === 'preview') {
    return <PreviewInspector tabId={activeTab.id} width={width} />;
  }
  return <AgentInspector width={width} />;
}

function InspectorView({
  activeTab,
  orgId,
  width,
}: {
  activeTab: IdeTab;
  orgId: string | null;
  width?: number;
}): React.ReactNode {
  if (activeTab.kind === 'workflow') {
    return <WorkflowInspectorHost width={width} />;
  }
  if (activeTab.kind === 'file' && activeTab.path && activeTab.target?.source === 'project') {
    return (
      <FileInspector
        width={width}
        file={{
          path: activeTab.path,
          dirty: Boolean(activeTab.dirty),
          projectId: activeTab.projectId,
        }}
      />
    );
  }
  return <InspectorFallback activeTab={activeTab} orgId={orgId} width={width} />;
}

function activeTabSupportsInspector(activeTab: IdeTab | null): boolean {
  if (!activeTab) {
    return false;
  }
  return (
    activeTab.kind === 'thread' ||
    activeTab.kind === 'spawn' ||
    activeTab.kind === 'file' ||
    activeTab.kind === 'dashboard' ||
    activeTab.kind === 'eval' ||
    activeTab.kind === 'preview' ||
    activeTab.kind === 'workflow'
  );
}

function EmptyDesk({
  showToolbar,
  inspectorOpen,
}: {
  showToolbar: boolean;
  inspectorOpen: boolean;
}): React.ReactNode {
  const { background } = useTheme();
  return (
    <>
      {showToolbar ? (
        <div className="flex h-11 shrink-0 items-center gap-2 px-3">
          <SidebarTrigger />
          <div className="ml-auto flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              data-testid="toggle-inspector"
              title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
              aria-pressed={inspectorOpen}
              disabled
              className={cn(inspectorOpen && 'bg-muted text-foreground')}
              onClick={() => useDeskStore.getState().toggleInspector()}
            >
              <PanelRightIcon />
              <span className="sr-only">{inspectorOpen ? 'Hide inspector' : 'Show inspector'}</span>
            </Button>
          </div>
        </div>
      ) : null}
      <div
        className="relative flex min-h-0 flex-1 flex-col overflow-hidden"
        data-testid="empty-desk"
      >
        <AppBackground variant={background} />
        <div className="relative z-10 flex min-h-0 flex-1 flex-col">
          <IdeHome />
        </div>
      </div>
    </>
  );
}

function MobileInspectorDrawer({
  open,
  onOpenChange,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  children: React.ReactNode;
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

function ProjectShell({
  onSidebarResizeStart,
  sidebarWidth,
  sidebarDragging,
  railMode,
  sidebarLabeled,
  modernShell,
}: {
  onSidebarResizeStart: (event: ReactMouseEvent) => void;
  sidebarWidth: number;
  sidebarDragging: boolean;
  railMode: boolean;
  sidebarLabeled: boolean;
  modernShell: boolean;
}) {
  const params = useParams();
  const { orgId, focus } = useStudioLocation();
  const workspace = useIdeTabs();
  const hasTabs = workspace.tabs.length > 0;
  useFindInFilesHotkey();
  const { closeTab, cycleTab } = useIdeTabNavigation();
  useShortcut(
    'tab.close',
    () => {
      const activeId = useIdeStore.getState().workspace.activeId;
      if (!activeId) {
        return false;
      }
      closeTab(activeId);
    },
    { enabled: hasTabs },
  );
  useShortcut('tab.next', () => cycleTab(1), { enabled: workspace.tabs.length > 1 });
  useShortcut('tab.previous', () => cycleTab(-1), { enabled: workspace.tabs.length > 1 });
  const activeTab = workspace.activeId
    ? (workspace.tabs.find((tab) => tab.id === workspace.activeId) ?? null)
    : null;
  const isMobile = useIsMobile();
  const inspectorOpen = useDeskStore((state) => state.inspectorOpen);
  const { width: inspectorWidth, dragging, shellRef, onResizeStart } = useInspectorWidth();
  const threadTabId =
    activeTab?.kind === 'thread' || activeTab?.kind === 'spawn' ? activeTab.id : null;
  useEffect(() => {
    if (threadTabId) {
      useDeskStore.getState().setInspectorOpen(false);
    }
  }, [threadTabId]);
  useIdeSync();
  const queryClient = useQueryClient();
  const { openBoard } = useStudioNavigation();
  const seededOrg = useRef<string | null>(null);
  useEffect(() => {
    if (!orgId || seededOrg.current === orgId) {
      return;
    }
    seededOrg.current = orgId;
    void ensureStarterBoard(orgId, queryClient)
      .then((result) => {
        if (!result) {
          return;
        }
        if (result.changed) {
          void queryClient.invalidateQueries({ queryKey: DESK_QUERY_KEY });
        }
        if (result.created) {
          openBoard(result.boardId);
        }
      })
      .catch(() => undefined);
  }, [orgId, openBoard, queryClient]);
  const bareProject = Boolean(params.projectId && focus.kind === 'none');
  const showInspector = !bareProject && inspectorOpen && activeTabSupportsInspector(activeTab);
  if (bareProject) {
    return <Navigate to={orgId ? studioPath.desk(orgId) : '/'} replace />;
  }
  if (modernShell) {
    return (
      <WorkflowInspectorProvider>
        <ModernProjectShell
          shellRef={shellRef}
          sidebarWidth={sidebarWidth}
          sidebarDragging={sidebarDragging}
          sidebarLabeled={sidebarLabeled}
          onSidebarResizeStart={onSidebarResizeStart}
          hasTabs={hasTabs}
          hasActiveTab={Boolean(activeTab)}
          inspectorOpen={inspectorOpen}
          inspectorWidth={inspectorWidth}
          inspector={
            showInspector && activeTab ? (
              <InspectorView activeTab={activeTab} orgId={orgId} />
            ) : null
          }
          inspectorDragging={dragging}
          onInspectorResizeStart={onResizeStart}
          emptyDesk={<EmptyDesk showToolbar={false} inspectorOpen={inspectorOpen} />}
          orgId={orgId}
        />
      </WorkflowInspectorProvider>
    );
  }
  const inspector =
    showInspector && activeTab ? (
      <InspectorView
        activeTab={activeTab}
        orgId={orgId}
        width={isMobile ? undefined : inspectorWidth}
      />
    ) : null;
  return (
    <WorkflowInspectorProvider>
      <div ref={shellRef} className="flex min-h-svh w-full" data-testid="project-shell">
        {railMode ? (
          <ProjectRail
            width={sidebarWidth}
            dragging={sidebarDragging}
            labeled={sidebarLabeled}
            onResizeStart={onSidebarResizeStart}
          />
        ) : (
          <ProjectSidebar onResizeStart={onSidebarResizeStart} />
        )}
        <SidebarInset className="min-w-0 bg-background">
          {hasTabs ? (
            <div className="flex min-h-0 min-w-0 flex-1">
              <IdeLayoutView />
            </div>
          ) : (
            <EmptyDesk showToolbar={!railMode} inspectorOpen={inspectorOpen} />
          )}
        </SidebarInset>
        {inspector && !isMobile ? (
          <>
            <Resizer
              label="Resize inspector"
              testId="inspector-split-resize"
              dragging={dragging}
              onResizeStart={onResizeStart}
            />
            {inspector}
          </>
        ) : null}
        {inspector && isMobile ? (
          <MobileInspectorDrawer
            open={showInspector}
            onOpenChange={(open) => useDeskStore.getState().setInspectorOpen(open)}
          >
            {inspector}
          </MobileInspectorDrawer>
        ) : null}
        <EvalOverlays />
      </div>
    </WorkflowInspectorProvider>
  );
}
