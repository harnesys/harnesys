import type { ActorRef } from '@harnesys/contracts';
import { Building2Icon, type LucideIcon } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { RowChip } from '@/shared/ui/capability-rows';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';
import { ActorAvatar } from './actor-avatar';
import { ActorKindBadge } from './actor-badges';
import {
  type ActorPickerEntry,
  type ActorPickerGroup,
  type ActorPickerUnitOption,
} from './actor-picker-entry';
import { type ActorPickerClear, ActorPickerMenu } from './actor-picker-menu';

export interface ActorPickerProps {
  groups: readonly ActorPickerGroup[];
  /** Selected actor shown in the trigger. */
  value?: ActorRef | null;
  /** Selected unit shown in the trigger when there is no actor value. */
  unitValue?: ActorPickerUnitOption | null;
  placeholder?: string;
  placeholderIcon?: LucideIcon;
  searchPlaceholder?: string;
  emptyText?: string;
  disabled?: boolean;
  testId?: string;
  triggerClassName?: string;
  /** Optional command row above the groups, e.g. "Unassign" or "No department". */
  clear?: ActorPickerClear;
  onSelect: (entry: ActorPickerEntry) => void;
}

function pickerCheckedIds(value: ActorRef | null, unitValue: ActorPickerUnitOption | null) {
  if (value) {
    return [value.id];
  }
  if (unitValue) {
    return [unitValue.id];
  }
  return [];
}

function ActorPickerTriggerContent({
  value,
  unitValue,
  placeholder,
  placeholderIcon: PlaceholderIcon,
}: {
  value: ActorRef | null;
  unitValue: ActorPickerUnitOption | null;
  placeholder: string;
  placeholderIcon?: LucideIcon;
}) {
  if (value) {
    return (
      <>
        <ActorAvatar actor={value} size="sm" />
        <span className="min-w-0 flex-1 truncate text-left">{value.displayName}</span>
        <ActorKindBadge kind={value.kind} />
      </>
    );
  }
  if (unitValue) {
    return (
      <>
        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
          <Building2Icon className="size-3" />
        </span>
        <span className="min-w-0 flex-1 truncate text-left">{unitValue.name}</span>
        <RowChip tone="neutral">Unit</RowChip>
      </>
    );
  }
  return (
    <>
      {PlaceholderIcon ? (
        <PlaceholderIcon className="size-3.5 shrink-0" aria-hidden="true" />
      ) : null}
      <span className="text-muted-foreground">{placeholder}</span>
    </>
  );
}

export function ActorPicker({
  groups,
  value = null,
  unitValue = null,
  placeholder = 'Select an actor',
  placeholderIcon,
  searchPlaceholder = 'Search people and agents',
  emptyText = 'No matching actors',
  disabled = false,
  testId,
  triggerClassName,
  clear,
  onSelect,
}: ActorPickerProps) {
  const [open, setOpen] = useState(false);
  const checkedIds = pickerCheckedIds(value, unitValue);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={disabled}
        render={
          <Button
            type="button"
            variant="outline"
            size="sm"
            className={cn('h-auto min-h-7 w-full justify-start gap-2 py-1', triggerClassName)}
            data-testid={testId}
          />
        }
      >
        <ActorPickerTriggerContent
          value={value}
          unitValue={unitValue}
          placeholder={placeholder}
          placeholderIcon={placeholderIcon}
        />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 p-2">
        <ActorPickerMenu
          groups={groups}
          searchPlaceholder={searchPlaceholder}
          emptyText={emptyText}
          checkedIds={checkedIds}
          clear={
            clear
              ? {
                  ...clear,
                  onClear: () => {
                    setOpen(false);
                    clear.onClear();
                  },
                }
              : undefined
          }
          onPick={(entry) => {
            setOpen(false);
            onSelect(entry);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
