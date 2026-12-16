import { useQuery } from '@tanstack/react-query';
import { providersQuery } from '@/shared/api';
import { getActiveOrgId } from '@/shared/api/active-org';
import { cn } from '@/shared/lib/utils';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import type { ModelOption } from '../model/model-groups';
import { modelGroups, modelOptions } from '../model/model-groups';

function optionLabel(item: ModelOption): string {
  if (!item.usable) {
    return `${item.name} — ${item.reason}`;
  }
  return item.kind !== undefined && item.kind !== 'chat'
    ? `${item.name} — ${item.kind}`
    : item.name;
}

interface ModelSelectProps {
  value: string | null;
  onChange: (value: string | null) => void;
  disabled?: boolean;
  id?: string;
  placeholder?: string;
  triggerClassName?: string;
  size?: 'sm' | 'default';
  orgId?: string;
  emptyLabel?: string;
  /** Model kinds offered as selectable; defaults to chat models only. */
  kinds?: readonly string[];
}
export function ModelSelect({
  value,
  onChange,
  disabled,
  id,
  placeholder = 'Select model',
  triggerClassName,
  size = 'default',
  orgId: orgIdProp,
  emptyLabel,
  kinds,
}: ModelSelectProps) {
  const orgId = orgIdProp ?? getActiveOrgId() ?? '';
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  const groups = modelGroups(providers, kinds ?? ['chat']);
  const items = modelOptions(groups);
  const hasEmptyOption = emptyLabel !== undefined;
  const empty = items.length === 0;
  const selected = items.find((item) => item.value === value);
  const selectedLabel = selected?.name;
  const selectedKind = selected?.kind;
  const showSelectedKind =
    selected?.usable === true && selectedKind !== undefined && selectedKind !== 'chat';
  const emptySelected = hasEmptyOption && (value === null || value === '');
  let triggerPlaceholder = empty ? 'Attach a model first' : placeholder;
  if (emptySelected) {
    triggerPlaceholder = emptyLabel;
  }
  return (
    <Select
      items={[
        ...(hasEmptyOption ? [{ value: '', label: emptyLabel }] : []),
        ...items.map((item) => ({
          value: item.value,
          label: optionLabel(item),
        })),
      ]}
      value={hasEmptyOption ? (value ?? '') : value || null}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onChange(next === '' ? null : next);
        }
      }}
      disabled={disabled || (!hasEmptyOption && empty)}
    >
      <SelectTrigger id={id} size={size} className={triggerClassName} data-testid="model-select">
        {selectedLabel ? (
          <span
            className={cn(
              'flex min-w-0 flex-1 items-center gap-1 text-left font-mono',
              !selected?.usable && 'text-status-warn',
            )}
            title={selected?.usable ? undefined : `Model unavailable: ${selected?.reason}`}
          >
            <span className="truncate">{selectedLabel}</span>
            {showSelectedKind ? (
              <span className="text-muted-foreground">· {selectedKind}</span>
            ) : null}
          </span>
        ) : (
          <SelectValue placeholder={triggerPlaceholder} />
        )}
      </SelectTrigger>
      <SelectContent align="start">
        {hasEmptyOption ? (
          <>
            <SelectItem value="">{emptyLabel}</SelectItem>
            <SelectSeparator />
          </>
        ) : null}
        {groups.map((group) => (
          <SelectGroup key={group.provider}>
            <SelectLabel>{group.provider}</SelectLabel>
            {group.models.map((item) => (
              <SelectItem
                key={item.value}
                value={item.value}
                disabled={!item.usable}
                className="font-mono"
              >
                <div className="min-w-0 truncate">{optionLabel(item)}</div>
              </SelectItem>
            ))}
          </SelectGroup>
        ))}
      </SelectContent>
    </Select>
  );
}
