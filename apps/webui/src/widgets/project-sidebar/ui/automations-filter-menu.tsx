import { useQuery } from '@tanstack/react-query';
import { type ClientAutomation, toClientAutomation } from '@/entities/automation';
import { useAutomationsInProjects } from '@/features/desk';
import { automationKindLabel } from '@/integrations/registry';
import { archivedAutomationsQuery, automationKindsQuery } from '@/shared/api/automations';
import { useOrgId } from '@/shared/config/location';
import { useArchiveView } from '../model/archive-view.store';
import { automationKindKey, useAutomationsFilter } from '../model/automations-filter.store';
import type { SidebarMenuSection } from './sidebar-menu';

const KIND_COLOR_FALLBACK = '#94a3b8';

interface KindOption {
  key: string;
  label: string;
  color: string | null;
}

export function useAutomationsMenuSections(): SidebarMenuSection[] {
  const orgId = useOrgId() ?? '';
  const archivedView = useArchiveView((state) => state.view) === 'archived';
  const live = useAutomationsInProjects(orgId ? [orgId] : []);
  const hiddenKinds = useAutomationsFilter((state) => state.hiddenKinds);
  const onlyActive = useAutomationsFilter((state) => state.onlyActive);
  const toggleKind = useAutomationsFilter((state) => state.toggleKind);
  const toggleOnlyActive = useAutomationsFilter((state) => state.toggleOnlyActive);
  const reset = useAutomationsFilter((state) => state.reset);
  const archived = useQuery({
    ...archivedAutomationsQuery(orgId),
    enabled: Boolean(orgId) && archivedView,
  });
  const kinds = useQuery({ ...automationKindsQuery(orgId), enabled: Boolean(orgId) });
  const kindByKey = new Map(
    (kinds.data ?? []).map((kind) => [`${kind.integrationId}:${kind.kind}`, kind] as const),
  );
  const archivedItems: ClientAutomation[] = archivedView
    ? (archived.data ?? []).map(toClientAutomation)
    : [];
  const options = collectKindOptions(archivedView ? archivedItems : live, kindByKey);
  const filtersActive = hiddenKinds.length > 0 || onlyActive;
  const sections: SidebarMenuSection[] = [];
  if (options.length > 0) {
    sections.push({
      id: 'kind',
      label: 'Kind',
      items: options.map((option) => ({
        kind: 'checkbox' as const,
        id: option.key,
        label: <span className="truncate">{option.label}</span>,
        testId: `automations-kind-${option.key}`,
        checked: !hiddenKinds.includes(option.key),
        onCheckedChange: () => toggleKind(option.key),
        leading: (
          <span
            className="size-2 shrink-0 rounded-full"
            style={{ backgroundColor: option.color ?? KIND_COLOR_FALLBACK }}
          />
        ),
      })),
    });
  }
  sections.push({
    id: 'show',
    label: 'Show',
    items: [
      {
        kind: 'switch',
        id: 'only-active',
        label: 'Only active',
        testId: 'automations-only-active',
        checked: onlyActive,
        onCheckedChange: toggleOnlyActive,
      },
    ],
  });
  if (filtersActive) {
    sections.push({
      id: 'reset',
      items: [
        {
          kind: 'action',
          id: 'reset-filters',
          label: 'Reset filters',
          testId: 'automations-filter-reset',
          onClick: reset,
        },
      ],
    });
  }
  return sections;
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
