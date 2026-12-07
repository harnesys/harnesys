import { useQuery } from '@tanstack/react-query';
import { ListFilterIcon } from 'lucide-react';
import { type ClientAutomation, toClientAutomation } from '@/entities/automation';
import { useAutomationsInProjects } from '@/features/desk';
import { automationKindLabel } from '@/integrations/registry';
import { archivedAutomationsQuery, automationKindsQuery } from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSwitchItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import { automationKindKey, useAutomationsFilter } from '../model/automations-filter.store';

const KIND_COLOR_FALLBACK = '#94a3b8';

interface KindOption {
  key: string;
  label: string;
  color: string | null;
}

export function AutomationsFilterMenu() {
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const showArchived = useAutomationsFilter((state) => state.showArchived);
  const filtersActive = hiddenKinds.length > 0 || onlyActive || showArchived;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Filter automations"
            aria-label="Filter automations"
            data-testid="automations-filter"
            className="relative"
          />
        }
      >
        <ListFilterIcon
          className={cn(
            'size-3.5 text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground',
            filtersActive && 'text-sidebar-foreground',
          )}
        />
        {filtersActive ? (
          <span className="absolute top-1 right-1 size-1.5 rounded-full bg-sidebar-foreground/60">
            <span className="sr-only">Filter active</span>
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <AutomationsFilterOptions />
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function AutomationsFilterOptions() {
  const orgId = useOrgId() ?? '';
  const live = useAutomationsInProjects(orgId ? [orgId] : []);
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const showArchived = useAutomationsFilter((state) => state.showArchived);
  const toggleKind = useAutomationsFilter((state) => state.toggleKind);
  const toggleOnlyActive = useAutomationsFilter((state) => state.toggleOnlyActive);
  const toggleShowArchived = useAutomationsFilter((state) => state.toggleShowArchived);
  const reset = useAutomationsFilter((state) => state.reset);
  const archived = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: Boolean(orgId) && showArchived,
  });
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const kindByKey = new Map(
    (kinds.data ?? []).map((kind) => [`${kind.integrationId}:${kind.kind}`, kind] as const),
  );
  const archivedItems: ClientAutomation[] = showArchived
    ? (archived.data ?? []).map(toClientAutomation)
    : [];
  const options = collectKindOptions([...live, ...archivedItems], kindByKey);
  const filtersActive = hiddenKinds.length > 0 || onlyActive || showArchived;
  return (
    <>
      {options.length > 0 ? (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Kind</DropdownMenuLabel>
            {options.map((option) => (
              <DropdownMenuCheckboxItem
                key={option.key}
                checked={!hiddenKinds.includes(option.key)}
                onCheckedChange={() => toggleKind(option.key)}
                data-testid={`automations-kind-${option.key}`}
              >
                <span
                  className="size-2 shrink-0 rounded-full"
                  style={{ backgroundColor: option.color ?? KIND_COLOR_FALLBACK }}
                />
                <span className="truncate">{option.label}</span>
              </DropdownMenuCheckboxItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      ) : null}
      <DropdownMenuGroup>
        <DropdownMenuLabel>Show</DropdownMenuLabel>
        <DropdownMenuSwitchItem
          checked={onlyActive}
          onCheckedChange={toggleOnlyActive}
          data-testid="automations-only-active"
        >
          Only active
        </DropdownMenuSwitchItem>
        <DropdownMenuSwitchItem
          checked={showArchived}
          onCheckedChange={toggleShowArchived}
          data-testid="automations-show-archived"
        >
          Archived
        </DropdownMenuSwitchItem>
      </DropdownMenuGroup>
      {filtersActive ? (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={reset} data-testid="automations-filter-reset">
            Reset filters
          </DropdownMenuItem>
        </>
      ) : null}
    </>
  );
}

function collectKindOptions(
  items: readonly ClientAutomation[],
  kindByKey: ReadonlyMap<string, { label: string; color: string }>,
): KindOption[] {
  const seen = new Set<string>();
  const options: KindOption[] = [];
  for (const item of items) {
    const key = automationKindKey(item);
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const kind = kindByKey.get(key);
    options.push({
      key,
      label: kind?.label ?? automationKindLabel(item.integrationId, item.kind) ?? item.kind,
      color: kind?.color || null,
    });
  }
  return options.sort((left, right) => left.label.localeCompare(right.label));
}
