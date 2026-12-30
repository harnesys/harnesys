import { useEffect, useRef } from 'react';
import type { SettingsNavGroup } from '@/shared/config/settings-nav';
import { cn } from '@/shared/lib/utils';
import { SIDEBAR_SELECTED_ROW } from '@/shared/ui/sidebar-row';
import type { SettingsSearchMatch } from './settings-search-engine';
import {
  HighlightedText,
  matchesSettingsQuery,
  normalizeSettingsQuery,
} from './settings-search-text';

export function SettingsNav({
  groups,
  active,
  onSelect,
  testIdPrefix = 'settings-nav',
  className,
  vertical = false,
  mobileLayout = 'columns',
  query = '',
  matches,
  scrollActiveIntoView = false,
}: {
  groups: SettingsNavGroup[];
  active: string;
  onSelect: (id: string) => void;
  testIdPrefix?: string;
  className?: string;
  vertical?: boolean;
  mobileLayout?: 'columns' | 'tabs';
  query?: string;
  matches?: Record<string, SettingsSearchMatch>;
  scrollActiveIntoView?: boolean;
}) {
  const selectedRef = useRef<HTMLButtonElement | null>(null);
  const tabs = mobileLayout === 'tabs';
  const needle = normalizeSettingsQuery(query);
  const visibleGroups = groups
    .map((group) => {
      if (needle && matchesSettingsQuery(query, group.label)) {
        return group;
      }
      return {
        ...group,
        items: group.items.filter((item) => {
          if (!needle) {
            return true;
          }
          if (matches) {
            return Boolean(matches[item.id]);
          }
          return matchesSettingsQuery(query, item.label, item.description);
        }),
      };
    })
    .filter((group) => group.items.length > 0);
  useEffect(() => {
    if (!scrollActiveIntoView) {
      return;
    }
    selectedRef.current?.scrollIntoView({ block: 'center' });
  }, [scrollActiveIntoView]);
  const horizontalNavClass = tabs
    ? 'flex-row gap-1 overflow-x-auto overscroll-x-contain touch-pan-x md:h-full md:flex-col md:gap-5 md:overflow-y-auto'
    : 'flex-row gap-4 overflow-x-auto md:h-full md:flex-col md:gap-5 md:overflow-y-auto';
  const horizontalGroupClass = tabs
    ? 'w-max shrink-0 flex-row md:w-auto md:shrink md:flex-col'
    : 'min-w-36 md:min-w-0';
  return (
    <nav
      className={cn(
        'flex px-2 py-2',
        vertical ? 'h-full flex-col gap-5 overflow-y-auto' : horizontalNavClass,
        className,
      )}
      data-testid={`${testIdPrefix}`}
    >
      {visibleGroups.length === 0 ? (
        <p
          className="px-2 py-1 text-muted-foreground text-xs"
          data-testid={`${testIdPrefix}-empty`}
        >
          No matching settings
        </p>
      ) : null}
      {visibleGroups.map((group) => (
        <div
          key={group.id}
          data-active={group.items.some((item) => item.id === active) ? 'true' : 'false'}
          className={cn('flex flex-col gap-0.5', vertical ? 'min-w-0' : horizontalGroupClass)}
        >
          {group.label ? (
            <p className="px-2 pb-1 font-medium text-[11px] text-muted-foreground uppercase tracking-[0.08em]">
              <HighlightedText text={group.label} query={query} />
            </p>
          ) : null}
          {group.items.map((item) => {
            const selected = item.id === active;
            const match = matches?.[item.id];
            return (
              <button
                key={item.id}
                ref={selected ? selectedRef : undefined}
                type="button"
                data-testid={`${testIdPrefix}-${item.id}`}
                data-active={selected ? 'true' : 'false'}
                aria-current={selected ? 'page' : undefined}
                className={cn(
                  'flex min-h-7 items-center gap-2 rounded-md px-2.5 py-1 text-left text-sm transition-colors',
                  vertical && 'w-full',
                  tabs && 'shrink-0 whitespace-nowrap md:shrink',
                  selected
                    ? `${SIDEBAR_SELECTED_ROW} font-medium`
                    : 'text-muted-foreground hover:bg-sidebar-accent/70 hover:text-sidebar-foreground',
                )}
                onClick={() => onSelect(item.id)}
              >
                <item.icon className="size-3.5 shrink-0" />
                <span className="flex min-w-0 flex-1 flex-col">
                  <span className="min-w-0 truncate">
                    <HighlightedText text={item.label} query={query} />
                  </span>
                  {needle && match?.snippet ? (
                    <span className="min-w-0 truncate font-normal text-[10px] text-muted-foreground leading-snug">
                      <HighlightedText text={match.snippet} query={query} />
                    </span>
                  ) : null}
                </span>
                {needle && match ? (
                  <span className="shrink-0 font-normal text-[10px] text-muted-foreground tabular-nums">
                    {match.count}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      ))}
    </nav>
  );
}
