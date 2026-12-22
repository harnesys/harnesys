import { ArchiveIcon, ArchiveRestoreIcon, CogIcon } from 'lucide-react';
import { automationInk, automationStatusLabel, type ClientAutomation } from '@/entities/automation';
import { automationKindLabel } from '@/integrations/registry';
import { entityColorTintClass, entityColorTintStyle } from '@/shared/lib/entity-colors';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { IconRef } from '@/shared/ui/icon';
import { RowActivityTrailing } from '../model/row-status';
import { SidebarCardAction } from './sidebar-card-action';
import { SidebarCardRow } from './sidebar-card-row';
export function AutomationRow({
  automation,
  icon,
  color,
  selected,
  onSelect,
  onSettings,
  onArchive,
  onRestore,
}: {
  automation: ClientAutomation;
  icon: string;
  color: string | null;
  selected: boolean;
  onSelect: () => void;
  onSettings: () => void;
  onArchive?: () => void;
  onRestore?: () => void;
}) {
  const archived = automation.archivedAt != null;
  return (
    <SidebarCardRow
      testId={`automation-${automation.id}`}
      selected={selected}
      archived={archived}
      dataAttributes={{ 'data-archived': archived ? 'true' : 'false' }}
      leading={
        <span
          className={cn(
            'inline-flex size-7 shrink-0 items-center justify-center rounded-lg',
            entityColorTintClass(color),
          )}
          style={entityColorTintStyle(color)}
        >
          <IconRef icon={icon} className="size-4" />
        </span>
      }
      title={automation.label}
      meta={
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="min-w-0 truncate text-muted-foreground text-xs leading-4">
            {automationKindLabel(automation.integrationId, automation.kind) ?? automation.kind}
          </span>
          {automation.targetKind === 'notify' ? (
            <Badge variant="outline" className="shrink-0 text-[9px] leading-4">
              Notify: {automation.channel ?? 'unknown'}
            </Badge>
          ) : null}
          {automation.targetKind === 'script' ? (
            <Badge variant="outline" className="shrink-0 text-[9px] leading-4">
              Script
            </Badge>
          ) : null}
        </span>
      }
      metaRight={
        automation.running && !archived ? (
          <RowActivityTrailing activity="running" />
        ) : (
          <span
            className={cn('shrink-0 font-medium text-[11px]', automationInk(automation.status))}
          >
            {archived ? 'Archived' : automationStatusLabel(automation.status)}
          </span>
        )
      }
      actionsCount={archived ? 1 : 2}
      actions={
        archived ? (
          <SidebarCardAction
            label="Restore automation"
            icon={<ArchiveRestoreIcon />}
            data-testid={`automation-restore-${automation.id}`}
            onClick={(event) => {
              event.stopPropagation();
              onRestore?.();
            }}
          />
        ) : (
          <>
            <SidebarCardAction
              label="Configure automation"
              icon={<CogIcon />}
              data-testid={`automation-config-${automation.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onSettings();
              }}
            />
            <SidebarCardAction
              label="Archive automation"
              icon={<ArchiveIcon />}
              data-testid={`automation-archive-${automation.id}`}
              onClick={(event) => {
                event.stopPropagation();
                onArchive?.();
              }}
            />
          </>
        )
      }
      onClick={onSelect}
    />
  );
}
