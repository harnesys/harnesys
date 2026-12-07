import { ArchiveRestoreIcon, CogIcon } from 'lucide-react';
import { automationInk, automationStatusLabel, type ClientAutomation } from '@/entities/automation';
import { automationKindLabel } from '@/integrations/registry';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { IconRef } from '@/shared/ui/icon';
import { SIDEBAR_SELECTED_ROW, SidebarSelectedBar } from '@/shared/ui/sidebar-row';
export function AutomationRow({
  automation,
  icon,
  color,
  selected,
  onSelect,
  onSettings,
  onRestore,
}: {
  automation: ClientAutomation;
  icon: string;
  color: string | null;
  selected: boolean;
  onSelect: () => void;
  onSettings: () => void;
  onRestore?: () => void;
}) {
  const archived = automation.archivedAt != null;
  return (
    <div
      className={cn(
        'group/auto relative flex items-start rounded-md transition-colors hover:bg-sidebar-accent/70',
        selected && `${SIDEBAR_SELECTED_ROW} text-sidebar-accent-foreground`,
        archived && 'opacity-60 focus-within:opacity-100 hover:opacity-100',
      )}
      data-testid={`automation-${automation.id}`}
      data-selected={selected ? 'true' : 'false'}
      data-archived={archived ? 'true' : 'false'}
    >
      {selected ? <SidebarSelectedBar /> : null}
      <button
        type="button"
        className="flex min-w-0 flex-1 items-start gap-2 px-2 py-2 text-left"
        onClick={onSelect}
      >
        <span
          className={cn(
            'relative mt-0.5 inline-flex size-6 shrink-0 items-center justify-center rounded-md',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <IconRef icon={icon} className="size-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-sm leading-4 group-hover/auto:pr-7">
            {automation.label}
          </span>
          <span className="mt-0.5 flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span className="min-w-0 truncate text-[11px] text-muted-foreground leading-4">
                {automationKindLabel(automation.integrationId, automation.kind) ?? automation.kind}
              </span>
              {automation.targetKind === 'notify' ? (
                <Badge variant="outline" className="shrink-0 text-[9px] leading-4">
                  Notify: {automation.channel ?? 'unknown'}
                </Badge>
              ) : null}
            </span>
            <span className={cn('shrink-0 font-mono text-[8px]', automationInk(automation.status))}>
              {archived ? 'Archived' : automationStatusLabel(automation.status)}
            </span>
          </span>
        </span>
      </button>
      {archived ? (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute top-1 right-1 opacity-0 group-hover/auto:opacity-100"
          title="Restore automation"
          data-testid={`automation-restore-${automation.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onRestore?.();
          }}
        >
          <ArchiveRestoreIcon className="text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
          <span className="sr-only">Restore automation</span>
        </Button>
      ) : (
        <Button
          variant="ghost"
          size="icon-xs"
          className="absolute top-1 right-1 opacity-0 group-hover/auto:opacity-100"
          title="Configure automation"
          data-testid={`automation-config-${automation.id}`}
          onClick={(event) => {
            event.stopPropagation();
            onSettings();
          }}
        >
          <CogIcon className="text-sidebar-foreground/50 group-hover/button:text-sidebar-foreground" />
          <span className="sr-only">Configure automation</span>
        </Button>
      )}
    </div>
  );
}
