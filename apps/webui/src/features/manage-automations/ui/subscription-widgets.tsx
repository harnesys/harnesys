import { useState } from 'react';
import { useNavigate } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import type { FormWidgetProps } from '@/shared/descriptor-forms';
import { parseCommaList, serializeCommaList } from '@/shared/descriptor-forms/model/comma-list';
import { Input } from '@/shared/ui/input';
import type { SubscriptionFiltersState } from '../model/subscription';
import { buildFiltersJson, filtersStateOf, subscriptionRowsError } from '../model/subscription';
import { EventPickerField } from './event-picker-field';
import { SubscriptionFiltersField } from './subscription-filters-field';

/** Event-glob picker for the subscription `events` field; plain text without an org context. */
export function EventPatternsField({ value, onChange, addon }: FormWidgetProps) {
  const navigate = useNavigate();
  const orgId = addon?.orgId ?? '';
  if (orgId === '') {
    return (
      <Input
        value={typeof value === 'string' ? value : ''}
        placeholder="platform:issues:*, platform:runs:failed"
        onChange={(event) => onChange(event.target.value)}
      />
    );
  }
  return (
    <EventPickerField
      orgId={orgId}
      value={parseCommaList(value)}
      onChange={(events) => onChange(serializeCommaList(events))}
      onOpenAddon={(addonId) => void navigate(studioPath.addon(orgId, addonId))}
    />
  );
}

/** Row-based payload-filter editor bound to the subscription `filters` JSON string. */
export function EventFiltersField({ value, onChange }: FormWidgetProps) {
  const [state, setState] = useState<SubscriptionFiltersState>(() =>
    filtersStateOf(typeof value === 'string' ? value : ''),
  );
  const built = buildFiltersJson(state);
  const rowsError = subscriptionRowsError(state);
  const update = (patch: Partial<SubscriptionFiltersState>) => {
    const next = { ...state, ...patch };
    setState(next);
    const nextBuilt = buildFiltersJson(next);
    onChange(nextBuilt.json ?? (next.useRawFilters ? next.rawFilters : ''));
  };
  return (
    <div className="flex flex-col gap-1">
      <SubscriptionFiltersField
        rows={state.filterRows}
        raw={state.rawFilters}
        rawMode={state.useRawFilters}
        rawError={built.error}
        onRows={(filterRows) => update({ filterRows })}
        onRaw={(rawFilters) => update({ rawFilters })}
        onRawMode={(useRawFilters) => update({ useRawFilters })}
      />
      {rowsError === null ? null : <p className="text-destructive text-xs">{rowsError}</p>}
    </div>
  );
}
