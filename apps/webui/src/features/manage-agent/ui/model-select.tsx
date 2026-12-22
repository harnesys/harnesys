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
  /** Trigger label for a non-empty value that is missing from the model catalog. */
  unmatchedLabel?: string;
  /** Model kinds offered as selectable; defaults to chat models only. */
  kinds?: readonly string[];
  /** Extra options shown before provider groups, e.g. an org-level sentinel. */
  topOptions?: readonly { value: string; label: string }[];
}

function selectItems(
  items: readonly ModelOption[],
  emptyLabel: string | undefined,
  unmatched: string | null,
  unmatchedLabel: string | undefined,
  topOptions: readonly { value: string; label: string }[] | undefined,
): { value: string; label: string }[] {
  const out: { value: string; label: string }[] = [];
  if (emptyLabel !== undefined) {
    out.push({ value: '', label: emptyLabel });
  }
  for (const item of topOptions ?? []) {
    out.push({ value: item.value, label: item.label });
  }
  for (const item of items) {
    out.push({ value: item.value, label: optionLabel(item) });
  }
  if (unmatched !== null && unmatchedLabel !== undefined) {
    out.push({ value: unmatched, label: unmatchedLabel });
  }
  return out;
}

function triggerPlaceholderOf(
  empty: boolean,
  emptyLabel: string | undefined,
  value: string | null | undefined,
  placeholder: string,
): string {
  if (emptyLabel !== undefined && (value === null || value === '')) {
    return emptyLabel;
  }
  return empty ? 'Attach a model first' : placeholder;
}

function selectedTitle(
  selected: ModelOption | undefined,
  unmatchedLabel: string | undefined,
): string | undefined {
  if (unmatchedLabel !== undefined) {
    return unmatchedLabel;
  }
  if (selected?.usable) {
    return undefined;
  }
  return `Model unavailable: ${selected?.reason}`;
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
  unmatchedLabel,
  kinds,
  topOptions,
}: ModelSelectProps) {
  const orgId = orgIdProp ?? getActiveOrgId() ?? '';
  const providers = useQuery(providersQuery(orgId)).data ?? [];
  const groups = modelGroups(providers, kinds ?? ['chat']);
  const items = modelOptions(groups);
  const top = (topOptions ?? []).map<ModelOption>((item) => ({
    value: item.value,
    name: item.label,
    provider: '',
    usable: true,
    reason: '',
  }));
  const hasEmptyOption = emptyLabel !== undefined;
  const empty = items.length === 0;
  const selected = [...top, ...items].find((item) => item.value === value);
  const selectedLabel = selected?.name;
  const selectedKind = selected?.kind;
  const showSelectedKind =
    selected?.usable === true && selectedKind !== undefined && selectedKind !== 'chat';
  const unmatched = value !== null && value !== '' && selected === undefined ? value : null;
  const unmatchedLabelText =
    unmatched === null ? undefined : (unmatchedLabel ?? `${unmatched} — not attached`);
  const triggerPlaceholder = triggerPlaceholderOf(empty, emptyLabel, value, placeholder);
  const triggerTitle = selectedTitle(selected, unmatchedLabelText);
  return (
    <Select
      items={selectItems(items, emptyLabel, unmatched, unmatchedLabelText, topOptions)}
      value={hasEmptyOption ? (value ?? '') : value || null}
      onValueChange={(next) => {
        if (typeof next === 'string') {
          onChange(next === '' ? null : next);
        }
      }}
      disabled={disabled || (!hasEmptyOption && empty)}
    >
      <SelectTrigger id={id} size={size} className={triggerClassName} data-testid="model-select">
        {selectedLabel || unmatchedLabelText ? (
          <span
            className={cn(
              'flex min-w-0 flex-1 items-center gap-1 text-left font-mono',
              (!selected?.usable || unmatched !== null) && 'text-status-warn',
            )}
            title={triggerTitle}
          >
            <span className="truncate">{selectedLabel ?? unmatchedLabelText}</span>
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
        {top.length > 0 ? (
          <>
            {top.map((item) => (
              <SelectItem key={item.value} value={item.value} className="font-mono">
                <div className="min-w-0 truncate">{item.name}</div>
              </SelectItem>
            ))}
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
        {unmatched === null || unmatchedLabelText === undefined ? null : (
          <>
            <SelectSeparator />
            <SelectItem value={unmatched} className="font-mono text-status-warn">
              <div className="min-w-0 truncate">{unmatchedLabelText}</div>
            </SelectItem>
          </>
        )}
      </SelectContent>
    </Select>
  );
}
