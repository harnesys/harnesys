import type { AutomationKind } from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronRightIcon, PlusIcon, ZapIcon } from 'lucide-react';
import { useState } from 'react';
import type { Agent } from '@/entities/agent';
import { type ClientAutomation, toClientAutomation } from '@/entities/automation';
import { deskAutomationsQueryKey, useAutomationsInProjects } from '@/features/desk';
import { useAutomationConfig, useCreateAutomation } from '@/features/manage-automations';
import { automationKindLabel } from '@/integrations/registry';
import { restoreOrgAddonTrigger } from '@/shared/api/addon-triggers';
import {
  archivedAutomationsQuery,
  archivedAutomationsQueryKey,
  automationKindsQuery,
} from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { useStudioNavigation } from '@/shared/config/navigation';
import { isSearchableQuery } from '@/shared/lib/searchable-query';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { IconRef } from '@/shared/ui/icon';
import { automationKindKey, useAutomationsFilter } from '../model/automations-filter.store';
import { AutomationRow } from './automation-row';
import { AutomationsFilterMenu } from './automations-filter-menu';
import { SectionSearchButton, SectionSearchInput } from './section-search';
import { SidebarEmpty } from './sidebar-empty';

function AutomationsSectionCreateButton({
  agents,
  onDone,
}: {
  agents: Agent[];
  onDone?: () => void;
}) {
  const createAutomation = useCreateAutomation(agents, onDone);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-xs"
      title="New automation"
      aria-label="New automation"
      data-testid="automations-create"
      onClick={createAutomation}
    >
      <PlusIcon className="size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
      <span className="sr-only">New automation</span>
    </Button>
  );
}

export function AutomationsSectionActions({
  agents,
  onDone,
}: {
  agents: Agent[];
  onDone?: () => void;
}) {
  return (
    <>
      <AutomationsSearchToggle />
      <AutomationsFilterMenu />
      <AutomationsSectionCreateButton agents={agents} onDone={onDone} />
    </>
  );
}

export function AutomationsSearchToggle() {
  const query = useAutomationsFilter((state) => state.query);
  const searchOpen = useAutomationsFilter((state) => state.searchOpen);
  const toggleSearchOpen = useAutomationsFilter((state) => state.toggleSearchOpen);
  return (
    <SectionSearchButton
      open={searchOpen || isSearchableQuery(query)}
      hasQuery={query.length > 0}
      onToggle={toggleSearchOpen}
      label="Automations"
      testId="automations-search-toggle"
    />
  );
}

export interface AutomationsSectionProps {
  agents: Agent[];
  onSelectDone: () => void;
}

export function AutomationsSection({ agents, onSelectDone }: AutomationsSectionProps) {
  const orgId = useOrgId() ?? '';
  const automations = useAutomationsInProjects(orgId ? [orgId] : []);
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const collapsedKinds = useAutomationsFilter((state) => state.collapsedKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const showArchived = useAutomationsFilter((state) => state.showArchived);
  const query = useAutomationsFilter((state) => state.query);
  const searchOpen = useAutomationsFilter((state) => state.searchOpen);
  const setQuery = useAutomationsFilter((state) => state.setQuery);
  const toggleCollapsedKind = useAutomationsFilter((state) => state.toggleCollapsedKind);
  const reset = useAutomationsFilter((state) => state.reset);
  const [error, setError] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const archivedResult = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: Boolean(orgId) && showArchived,
  });
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const kindByKey = new Map(
    (kinds.data ?? []).map((kind) => [`${kind.integrationId}:${kind.kind}`, kind] as const),
  );
  const { openThread } = useStudioNavigation();
  const configure = useAutomationConfig();
  const createAutomation = useCreateAutomation(agents, onSelectDone);
  const archived = showArchived ? (archivedResult.data ?? []).map(toClientAutomation) : [];
  const rows = [...automations, ...archived];
  const needle = query.trim().toLowerCase();
  const searchActive = needle.length > 0;
  const visible = rows.filter((item) => {
    if (onlyActive && item.status !== 'active') {
      return false;
    }
    if (hiddenKinds.includes(automationKindKey(item))) {
      return false;
    }
    return !searchActive || item.label.toLowerCase().includes(needle);
  });
  const noMatches = visible.length === 0 && rows.length > 0;
  const loadingArchived = rows.length === 0 && showArchived && archivedResult.isPending;
  const groups = automationKindGroups(visible, kindByKey);
  const clearFilters = () => {
    reset();
    setQuery('');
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

  const renderAutomation = (item: ClientAutomation) => {
    const kind = kindByKey.get(`${item.integrationId}:${item.kind}`);
    return (
      <AutomationRow
        key={`${item.integrationId}:${item.kind}:${item.id}`}
        automation={item}
        icon={kind?.icon ?? 'zap'}
        color={kind?.color || null}
        selected={false}
        onSelect={() => {
          if (!item.threadId) {
            return;
          }
          openThread(item.projectId, item.threadId);
          onSelectDone();
        }}
        onSettings={() => {
          void configure({
            integrationId: item.integrationId,
            kind: item.kind,
            source: item.source,
            scopeId: orgId,
            agents,
            automation: item,
          });
        }}
        onRestore={() => void restore(item)}
      />
    );
  };

  return (
    <div className="flex flex-col gap-0.5 group-data-[collapsible=icon]:items-center">
      {searchOpen || isSearchableQuery(query) ? (
        <SectionSearchInput
          value={query}
          onValueChange={setQuery}
          label="Search automations"
          testId="automations-search"
        />
      ) : null}
      {error ? (
        <p className="px-2 pb-1 text-[11px] text-destructive" data-testid="automations-error">
          {error}
        </p>
      ) : null}
      {showArchived && archivedResult.isError ? (
        <p className="px-3 py-2 text-[11px] text-destructive">
          {archivedResult.error instanceof Error
            ? archivedResult.error.message
            : 'Archived automations are unavailable.'}
        </p>
      ) : null}
      {groups.map((group) => {
        const collapsed = collapsedKinds.includes(group.key);
        return (
          <div key={group.key} data-testid={`automations-group-${group.key}`}>
            <div className="flex items-center">
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md px-2 py-1 text-left text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent/70 hover:text-sidebar-accent-foreground"
                aria-expanded={!collapsed}
                data-testid={`automations-group-toggle-${group.key}`}
                onClick={() => toggleCollapsedKind(group.key)}
              >
                <ChevronRightIcon
                  className={cn(
                    'size-3.5 shrink-0 text-muted-foreground transition-transform',
                    !collapsed && 'rotate-90',
                  )}
                />
                <span className="flex size-4 shrink-0 items-center justify-center">
                  <IconRef
                    icon={group.icon}
                    className={cn('size-3.5', !group.color && 'text-muted-foreground')}
                  />
                </span>
                <span className="min-w-0 truncate font-semibold text-[11px]">{group.label}</span>
                <span className="font-mono text-[10px] text-muted-foreground/70">
                  {group.rows.length}
                </span>
              </button>
            </div>
            {collapsed ? null : group.rows.map((item) => renderAutomation(item))}
          </div>
        );
      })}
      {noMatches ? (
        <p className="px-3 py-2 text-[11px] text-muted-foreground">
          {searchActive ? 'No automations match the search.' : 'No automations match the filters.'}
          <button
            type="button"
            className="ml-1 text-sidebar-foreground underline-offset-2 hover:underline"
            onClick={clearFilters}
            data-testid="automations-filter-reset-inline"
          >
            Reset
          </button>
        </p>
      ) : null}
      {loadingArchived ? (
        <p className="px-3 py-2 text-[11px] text-muted-foreground">Loading archived automations…</p>
      ) : null}
      {visible.length === 0 && rows.length === 0 && !loadingArchived ? (
        <SidebarEmpty
          title="No automations yet"
          hint="Schedule recurring work and let an agent run it."
          icon={ZapIcon}
          actionLabel="New automation"
          onAction={createAutomation}
          testId="automations-empty"
        />
      ) : null}
    </div>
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
