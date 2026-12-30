import { type CSSProperties, lazy, type MouseEvent as ReactMouseEvent, Suspense } from 'react';
import { Navigate, useParams } from 'react-router';
import { useDeskStore } from '@/features/desk';
import {
  type IdeTab,
  useIdeStore,
  useIdeSync,
  useIdeTabNavigation,
  useIdeTabs,
} from '@/features/ide';
import { ProductTour } from '@/features/onboarding';
import { WorkflowInspectorHost, WorkflowInspectorProvider } from '@/features/workflows/common';
import { useStudioLocation } from '@/shared/config/location';
import { studioPath } from '@/shared/config/routes';
import { useShortcut } from '@/shared/services/shortcuts';
import { AppBackground } from '@/shared/ui/app-background';
import { SurfaceErrorBoundary } from '@/shared/ui/error-boundary';
import { SidebarProvider } from '@/shared/ui/sidebar';
import { useTheme } from '@/shared/ui/theme-provider';
import { AgentInspector } from '@/widgets/agent-inspector';
import { FileInspector } from '@/widgets/file-inspector';
import { IdeHome } from '@/widgets/ide-home';
import { PreviewInspector } from '@/widgets/preview-pane';
import { useFindInFilesHotkey } from '@/widgets/project-sidebar';
import { useInspectorWidth } from '../model/inspector-width';
import { useSidebarWidth } from '../model/sidebar-width';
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
  const { sidebarLayout } = useTheme();
  const sidebarLabeled = sidebarLayout === 'labeled';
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
        sidebarLabeled={sidebarLabeled}
      />
      <ProductTour />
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

function EmptyDesk(): React.ReactNode {
  const { background } = useTheme();
  return (
    <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="empty-desk">
      <AppBackground variant={background} />
      <div className="relative z-10 flex min-h-0 flex-1 flex-col">
        <IdeHome />
      </div>
    </div>
  );
}

function ProjectShell({
  onSidebarResizeStart,
  sidebarWidth,
  sidebarDragging,
  sidebarLabeled,
}: {
  onSidebarResizeStart: (event: ReactMouseEvent) => void;
  sidebarWidth: number;
  sidebarDragging: boolean;
  sidebarLabeled: boolean;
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
  const inspectorOpen = useDeskStore((state) => state.inspectorOpen);
  const { width: inspectorWidth, dragging, shellRef, onResizeStart } = useInspectorWidth();
  useIdeSync();
  const supportsInspector = activeTabSupportsInspector(activeTab);
  const bareProject = Boolean(params.projectId && focus.kind === 'none');
  const showInspector = !bareProject && inspectorOpen && supportsInspector;
  if (bareProject) {
    return <Navigate to={orgId ? studioPath.desk(orgId) : '/'} replace />;
  }
  return (
    <WorkflowInspectorProvider>
      <ModernProjectShell
        shellRef={shellRef}
        sidebarWidth={sidebarWidth}
        sidebarDragging={sidebarDragging}
        sidebarLabeled={sidebarLabeled}
        onSidebarResizeStart={onSidebarResizeStart}
        hasTabs={hasTabs}
        supportsInspector={supportsInspector}
        inspectorOpen={inspectorOpen}
        inspectorWidth={inspectorWidth}
        inspector={
          showInspector && activeTab ? (
            <SurfaceErrorBoundary
              surface="Inspector"
              resetKey={`${orgId ?? ''}:${activeTab.id}`}
              onBackToDesk={() => {
                useDeskStore.getState().setInspectorOpen(false);
              }}
              testId="inspector-error-boundary"
            >
              <InspectorView activeTab={activeTab} orgId={orgId} />
            </SurfaceErrorBoundary>
          ) : null
        }
        inspectorDragging={dragging}
        onInspectorResizeStart={onResizeStart}
        emptyDesk={<EmptyDesk />}
        orgId={orgId}
      />
    </WorkflowInspectorProvider>
  );
}
