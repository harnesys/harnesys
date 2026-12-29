import type { AutomationKind } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { PlusIcon, ZapIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type ClientAutomation, toClientAutomation } from '@/entities/automation';
import { deskAutomationsQueryKey, useAutomationsInProjects } from '@/features/desk';
import { useIdeStore } from '@/features/ide';
import { useCreateAutomation } from '@/features/manage-automations';
import { automationKindLabel } from '@/integrations/registry';
import { archiveOrgAddonTrigger, restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import {
  archivedAutomationsQuery,
  archivedAutomationsQueryKey,
  automationKindsQuery,
} from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { cn } from '@/shared/lib/utils';
import { IconRef } from '@/shared/ui/icon';
import { matchesArchiveView, useArchiveView } from '../model/archive-view.store';
import { automationKindKey, useAutomationsFilter } from '../model/automations-filter.store';
import { useSectionSearchStore } from '../model/section-search.store';
import { AutomationRow } from './automation-row';
import { useAutomationsMenuSections } from './automations-filter-menu';
import { SectionSearch } from './section-search';
import { SidebarCategory } from './sidebar-category';
import { SidebarEmpty } from './sidebar-empty';
import { SidebarGroup } from './sidebar-group';
import { SidebarMenu, type SidebarMenuSection } from './sidebar-menu';
import { SidebarNoMatches } from './sidebar-no-matches';
import { SidebarSkeleton } from './sidebar-skeleton';

export function AutomationsSectionActions({
  agents,
  onDone,
}: {
  agents: Agent[];
  onDone?: () => void;
}) {
  const createAutomation = useCreateAutomation(agents, onDone);
  const filterSections = useAutomationsMenuSections();
  const sections: SidebarMenuSection[] = [
    ...filterSections.filter((section) => section.id !== 'reset'),
    {
      id: 'actions',
      label: 'Actions',
      items: [
        {
          kind: 'action',
          id: 'new-automation',
          label: 'New automation',
          icon: PlusIcon,
          testId: 'automations-create',
          onClick: () => createAutomation(),
        },
      ],
    },
    ...filterSections.filter((section) => section.id === 'reset'),
  ];
  return (
    <SidebarMenu
      config={{
        trigger: { label: 'Automations actions', testId: 'automations-section-menu' },
        search: 'automations',
        createAction: {
          label: 'New automation',
          testId: 'automations-header-create',
          onClick: () => createAutomation(),
        },
        sections,
      }}
    />
  );
}

export interface AutomationsSectionProps {
  agents: Agent[];
  onSelectDone: () => void;
}

export function AutomationsSection({ agents, onSelectDone }: AutomationsSectionProps) {
  const orgId = useOrgId() ?? '';
  const archiveView = useArchiveView('automations');
  const archivedView = archiveView === 'archived';
  const automations = useAutomationsInProjects(orgId ? [orgId] : []);
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const collapsedKinds = useAutomationsFilter((state) => state.collapsedKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const query = useSectionSearchStore((state) => state.queries.automations);
  const setQuery = useSectionSearchStore((state) => state.setQuery);
  const setSectionQuery = (value: string) => setQuery('automations', value);
  const toggleCollapsedKind = useAutomationsFilter((state) => state.toggleCollapsedKind);
  const reset = useAutomationsFilter((state) => state.reset);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const archivedResult = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: Boolean(orgId) && archivedView,
  });
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const kindByKey = new Map(
    (kinds.data ?? []).map((kind) => [`${kind.integrationId}:${kind.kind}`, kind] as const),
  );
  const { openAutomation } = useStudioNavigation();
  const activeAutomationId = useIdeStore((state) => {
    const tab = state.workspace.tabs.find((item) => item.id === state.workspace.activeId);
    return tab?.kind === 'automation' ? (tab.automationId ?? null) : null;
  });
  const createAutomation = useCreateAutomation(agents, onSelectDone);
  const archived = archivedView ? (archivedResult.data ?? []).map(toClientAutomation) : [];
  const sourceRows = archivedView ? archived : automations;
  const rows = sourceRows.filter((item) =>
    matchesArchiveView(archiveView, (item.archivedAt ?? null) !== null),
  );
  const needle = query.trim().toLowerCase();
  const searchActive = needle.length > 0;
  const matches = (item: ClientAutomation) => {
    if (onlyActive && item.status !== 'active') {
      return false;
    }
    if (hiddenKinds.includes(automationKindKey(item))) {
      return false;
    }
    return !searchActive || item.label.toLowerCase().includes(needle);
  };
  const visible = rows.filter(matches);
  const visibleActive = archivedView ? [] : visible;
  const noMatches = visible.length === 0 && rows.length > 0;
  const loadingArchived = rows.length === 0 && archivedView && archivedResult.isPending;
  const groups = automationKindGroups(visibleActive, kindByKey);
  const clearFilters = () => {
    reset();
    setSectionQuery('');
  };

  const restore = async (item: ClientAutomation) => {
    setError(null);
    try {
      await restoreOrgAddonTrigger(orgId, item.integrationId, item.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const archive = async (item: ClientAutomation) => {
    setError(null);
    try {
      await archiveOrgAddonTrigger(orgId, item.integrationId, item.id);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: deskAutomationsQueryKey(orgId) }),
        queryClient.invalidateQueries({ queryKey: archivedAutomationsQueryKey(orgId) }),
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const renderAutomation = (item: ClientAutomation) => {
    const kind = kindByKey.get(`${item.integrationId}:${item.kind}`);
    return (
      <AutomationRow
        key={`${item.integrationId}:${item.kind}:${item.id}`}
        automation={item}
        icon={kind?.icon ?? 'zap'}
        color={kind?.color || null}
        selected={activeAutomationId === item.id}
        onSelect={() => {
          useIdeStore.getState().openAutomation(orgId, item.id);
          openAutomation(item.id);
          onSelectDone();
        }}
        onArchive={() => void archive(item)}
        onRestore={() => void restore(item)}
      />
    );
  };

  let emptyContent: ReactNode = null;
  if (visible.length === 0 && rows.length === 0 && !loadingArchived) {
    emptyContent = archivedView ? (
      <SidebarEmpty
        title="No archived automations"
        hint="Archived automations are kept here."
        icon={ZapIcon}
        testId="automations-archived-empty"
      />
    ) : (
      <SidebarEmpty
        title="No automations yet"
        hint="Schedule recurring work and let an agent run it."
        icon={ZapIcon}
        actionLabel="New automation"
        onAction={createAutomation}
        testId="automations-empty"
      />
    );
  }
  return (
    <SidebarCategory testId="automations-section">
      <SectionSearch
        section="automations"
        value={query}
        onValueChange={setSectionQuery}
        label="Search automations"
        testId="automations-search"
      />
      {error ? (
        <p className="px-2 pb-1 text-[11px] text-destructive" data-testid="automations-error">
          {error}
        </p>
      ) : null}
      {archivedView && archivedResult.isError ? (
        <p className="px-3 py-2 text-[11px] text-destructive">
          {archivedResult.error instanceof Error
            ? archivedResult.error.message
            : 'Archived automations are unavailable.'}
        </p>
      ) : null}
      {archivedView ? (
        <div className="flex flex-col gap-0.5">{visible.map(renderAutomation)}</div>
      ) : (
        groups.map((group) => {
          const collapsed = collapsedKinds.includes(group.key);
          return (
            <SidebarGroup
              key={group.key}
              testId={`automations-group-${group.key}`}
              expanded={!collapsed}
              onToggle={() => toggleCollapsedKind(group.key)}
              icon={
                <IconRef
                  icon={group.icon}
                  className={cn(!group.color && 'text-muted-foreground')}
                />
              }
              label={group.label}
              count={group.rows.length}
              toggleTestId={`automations-group-toggle-${group.key}`}
            >
              {group.rows.map((item) => renderAutomation(item))}
            </SidebarGroup>
          );
        })
      )}
      {noMatches ? (
        <SidebarNoMatches
          hint={
            searchActive ? 'No automations match the search.' : 'No automations match the filters.'
          }
          onReset={clearFilters}
          testId="automations-no-match"
          resetTestId="automations-filter-reset-inline"
        />
      ) : null}
      {loadingArchived ? <SidebarSkeleton rows={2} testId="automations-loading" /> : null}
      {emptyContent}
    </SidebarCategory>
  );
}

interface AutomationKindGroup {
  key: string;
  label: string;
  icon: string;
  color: string | null;
  rows: ClientAutomation[];
}

function automationKindGroups(
  items: readonly ClientAutomation[],
  kindByKey: ReadonlyMap<string, AutomationKind>,
): AutomationKindGroup[] {
  const groups = new Map<string, AutomationKindGroup>();
  for (const item of items) {
    const key = automationKindKey(item);
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(item);
      continue;
    }
    const kind = kindByKey.get(key);
    groups.set(key, {
      key,
      label: kind?.label ?? automationKindLabel(item.integrationId, item.kind) ?? item.kind,
      icon: kind?.icon ?? 'zap',
      color: kind?.color || null,
      rows: [item],
    });
  }
  return [...groups.values()].sort((left, right) => left.label.localeCompare(right.label));
}
