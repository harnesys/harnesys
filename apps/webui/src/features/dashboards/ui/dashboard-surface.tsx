import type { LayoutBatchItem, WidgetDoc, WidgetItem, WidgetTemplate } from '@harnesys/contracts';
import { materializeWidgetTemplate } from '@harnesys/contracts';
import { useQuery } from '@tanstack/react-query';
import { CheckIcon, CogIcon, PencilIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import {
  dashboardDetailQuery,
  dashboardsTemplatesQuery,
  useActivateDashboardWidget,
  useAddDashboardWidget,
  useDashboardsChangedSync,
  useDeleteDashboardWidget,
  useUpdateDashboardLayout,
  useUpdateDashboardWidget,
} from '@/features/dashboards/dashboards-queries';
import {
  dirtyDraftIds,
  useDashboardInspectorStore,
} from '@/features/dashboards/model/inspector-store';
import { useIdeStore } from '@/features/ide';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Button } from '@/shared/ui/button';
import { PageHeader, PageHeaderIcon } from '@/shared/ui/page-header';
import { Spinner } from '@/shared/ui/spinner';
import { toast } from '@/shared/ui/toast';
import { resolveIcon } from '../model/icon-options';
import { BoardCanvas } from './board/board-canvas';
import { openDashboardSettingsDialog } from './dashboard-settings-dialog';
import { WidgetTemplateGallery } from './widget-template-gallery';

export function DashboardSurface({ orgId, dashboardId }: { orgId: string; dashboardId: string }) {
  useDashboardsChangedSync(orgId);
  const detailQuery = useQuery(dashboardDetailQuery(orgId, dashboardId));
  const templatesQuery = useQuery(dashboardsTemplatesQuery(orgId));
  const [refreshTokens, setRefreshTokens] = useState<Record<string, number>>({});
  const updateLayout = useUpdateDashboardLayout(orgId, dashboardId);
  const addWidget = useAddDashboardWidget(orgId, dashboardId);
  const deleteWidget = useDeleteDashboardWidget(orgId, dashboardId);
  const activateWidget = useActivateDashboardWidget(orgId, dashboardId);
  const editMode = useDashboardInspectorStore((state) =>
    state.dashboardId === dashboardId ? state.editMode : false,
  );
  const setEditMode = useDashboardInspectorStore((state) => state.setEditMode);
  const selectWidget = useDashboardInspectorStore((state) => state.selectWidget);
  const clearDraft = useDashboardInspectorStore((state) => state.clearDraft);
  const clearSelection = useDashboardInspectorStore((state) => state.clearSelection);
  const drafts = useDashboardInspectorStore((state) => state.drafts);
  const setDraft = useDashboardInspectorStore((state) => state.setDraft);
  const [galleryOpen, setGalleryOpen] = useState(false);
  const widgets = detailQuery.data?.widgets ?? [];
  const hasDirtyDrafts = dirtyDraftIds(drafts, widgets).length > 0;
  const updateWidget = useUpdateDashboardWidget(orgId, dashboardId);

  /** Done exits edit mode and flushes every dirty draft to the server. */
  const finishEditing = async (): Promise<void> => {
    setEditMode(dashboardId, false);
    const dirty = dirtyDraftIds(drafts, widgets);
    if (dirty.length === 0) {
      return;
    }
    try {
      await Promise.all(
        dirty.map((widgetId) =>
          updateWidget.mutateAsync({
            widgetId,
            body: { doc: drafts[widgetId].doc },
            baseUpdatedAt: drafts[widgetId].baseUpdatedAt,
          }),
        ),
      );
      for (const widgetId of dirty) {
        clearDraft(widgetId);
      }
      toast.add({ title: 'Dashboard saved', type: 'success' });
    } catch {
      toast.add({ title: 'Some widgets failed to save', type: 'error' });
    }
  };

  // Selection is per-surface state and resets when the tab closes; buffered
  // drafts survive tab switches so switching never destroys unsaved work.
  useEffect(() => clearSelection, [clearSelection]);

  useEffect(() => {
    if (!hasDirtyDrafts) {
      return;
    }
    const warn = (event: BeforeUnloadEvent): void => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [hasDirtyDrafts]);

  if (detailQuery.isPending) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <Spinner className="size-5 text-muted-foreground" />
      </div>
    );
  }
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <p className="text-destructive text-sm">
          {detailQuery.error instanceof Error
            ? detailQuery.error.message
            : 'Failed to load dashboard'}
        </p>
      </div>
    );
  }

  const dashboard = detailQuery.data;
  const DashboardIcon = resolveIcon(dashboard.icon);
  const widgetCount = dashboard.widgets.length;
  const subtitle = `${widgetCount} ${widgetCount === 1 ? 'widget' : 'widgets'} · Updated ${relativeTimeText(dashboard.updatedAt)}`;
  const nextY = dashboard.widgets.reduce(
    (max, widget) => Math.max(max, widget.rect.y + widget.rect.h),
    0,
  );

  const addTemplate = (template: WidgetTemplate): void => {
    setGalleryOpen(false);
    addWidget.mutate(
      {
        rect: { ...template.rect, y: nextY },
        doc: materializeWidgetTemplate(template, orgId),
      },
      { onSuccess: (result) => selectWidget(dashboard.id, result.widgetId) },
    );
  };

  const duplicateWidget = (widget: (typeof widgets)[number]): void => {
    addWidget.mutate(
      {
        rect: { ...widget.rect, y: nextY },
        doc: { ...widget.doc, title: `${widget.doc.title} copy`.slice(0, 120) },
      },
      { onSuccess: (result) => selectWidget(dashboard.id, result.widgetId) },
    );
  };

  const importWidget = (widgetId: string, doc: WidgetDoc): void => {
    const widget = widgets.find((candidate) => candidate.id === widgetId);
    if (!widget) {
      return;
    }
    setDraft(widgetId, doc, widget.updatedAt);
    selectWidget(dashboard.id, widgetId);
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="ide-dashboard">
      <PageHeader
        icon={
          <PageHeaderIcon
            className={entityColorTintClass(dashboard.color)}
            style={entityColorTintStyle(dashboard.color)}
          >
            <DashboardIcon className="size-4" />
          </PageHeaderIcon>
        }
        title={dashboard.name}
        subtitle={subtitle}
        badge={
          dashboard.widgets.some((widget) => widget.status === 'draft') ? (
            <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 text-[9px] text-muted-foreground uppercase">
              Draft widgets
            </span>
          ) : undefined
        }
        actions={
          <>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title="Add widget"
              aria-label="Add widget"
              data-testid="dashboards-add-widget"
              className="text-muted-foreground"
              disabled={addWidget.isPending}
              onClick={() => setGalleryOpen(true)}
            >
              <PlusIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              title={editMode ? 'Done editing' : 'Edit dashboard'}
              aria-label={editMode ? 'Done editing' : 'Edit dashboard'}
              data-testid="dashboards-edit-mode"
              className={editMode ? 'text-foreground' : 'text-muted-foreground'}
              onClick={() => {
                if (editMode) {
                  void finishEditing();
                } else {
                  setEditMode(dashboardId, true);
                }
              }}
            >
              {editMode ? <CheckIcon /> : <PencilIcon />}
            </Button>
          </>
        }
        menu={[
          {
            id: 'settings',
            label: 'Dashboard settings',
            icon: <CogIcon className="size-3.5" />,
            testId: 'dashboard-settings-open',
            section: 'secondary',
            toolbar: 'icon',
            variant: 'outline',
            onClick: () => {
              void openDashboardSettingsDialog(dashboardId, {
                name: dashboard.name,
                color: dashboard.color,
                icon: dashboard.icon,
              }).then((result) => {
                if (result?.action === 'removed') {
                  useIdeStore.getState().closeByEntity(orgId, 'dashboard', dashboardId);
                }
              });
            },
          },
        ]}
      />
      <BoardCanvas
        dashboard={dashboard}
        refreshTokens={refreshTokens}
        onCommitLayout={(items: LayoutBatchItem[]) => updateLayout.mutate({ items })}
        onRemove={(widgetId) => deleteWidget.mutate(widgetId)}
        onActivate={(widgetId) => activateWidget.mutate(widgetId)}
        onRefresh={(widgetId) => {
          setRefreshTokens((prev) => ({ ...prev, [widgetId]: (prev[widgetId] ?? 0) + 1 }));
          toast.add({ title: 'Refreshing widget sources', type: 'info' });
        }}
        onAddWidget={() => setGalleryOpen(true)}
        onDuplicate={duplicateWidget}
        onImport={importWidget}
        onCommitItems={(widgetId: string, items: WidgetItem[]) => {
          const widget = widgets.find((candidate) => candidate.id === widgetId);
          if (!widget) {
            return;
          }
          const doc = drafts[widgetId]?.doc ?? widget.doc;
          setDraft(widgetId, { ...doc, items }, widget.updatedAt);
        }}
      />
      <WidgetTemplateGallery
        open={galleryOpen}
        onOpenChange={setGalleryOpen}
        onPick={addTemplate}
        templates={templatesQuery.data?.items}
      />
    </div>
  );
}
