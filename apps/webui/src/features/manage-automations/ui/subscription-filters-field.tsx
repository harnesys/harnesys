import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { SubscriptionFilterKind, SubscriptionFilterRow } from '../model/subscription';

const KIND_ITEMS: Array<{ value: SubscriptionFilterKind; label: string }> = [
  { value: 'equals', label: 'Equals' },
  { value: 'list', label: 'Value list' },
  { value: 'glob', label: 'Glob' },
];

const KIND_PLACEHOLDER: Record<SubscriptionFilterKind, string> = {
  equals: 'closed',
  list: 'status, priority',
  glob: 'feat-*',
};

const EMPTY_ROW: SubscriptionFilterRow = { path: '', kind: 'equals', value: '' };

/**
 * Payload-filter editor: freeform {path, value} rows with an equality / value
 * list / glob matcher per row, plus a raw-JSON fallback validated client-side.
 */
export function SubscriptionFiltersField({
  rows,
  raw,
  rawMode,
  rawError,
  onRows,
  onRaw,
  onRawMode,
}: {
  rows: SubscriptionFilterRow[];
  raw: string;
  rawMode: boolean;
  rawError: string | null;
  onRows: (rows: SubscriptionFilterRow[]) => void;
  onRaw: (value: string) => void;
  onRawMode: (value: boolean) => void;
}) {
  const patchRow = (index: number, patch: Partial<SubscriptionFilterRow>): void => {
    onRows(rows.map((row, position) => (position === index ? { ...row, ...patch } : row)));
  };
  const removeRow = (index: number): void => {
    onRows(rows.filter((_, position) => position !== index));
  };
  return (
    <Field>
      <div className="flex items-center justify-between gap-2">
        <FieldLabel>Payload filters</FieldLabel>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          onClick={() => onRawMode(!rawMode)}
          data-testid="filters-mode-toggle"
        >
          {rawMode ? 'Back to rows' : 'Edit as JSON'}
        </Button>
      </div>
      {rawMode ? (
        <div className="flex flex-col gap-1">
          <Textarea
            value={raw}
            onChange={(event) => onRaw(event.target.value)}
            placeholder='{"issue.id": "…", "change": ["status", "closed"]}'
            className="min-h-24 font-mono text-xs"
            aria-invalid={rawError !== null || undefined}
            data-testid="filters-raw"
          />
          {rawError !== null ? (
            <p className="text-destructive text-xs" data-testid="filters-raw-error">
              {rawError}
            </p>
          ) : null}
        </div>
      ) : (
        <div className="flex flex-col gap-1.5" data-testid="filters-rows">
          {rows.map((row, index) => (
            <div
              key={index}
              className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,0.9fr)_minmax(0,1.6fr)_auto] items-center gap-1.5"
            >
              <Input
                value={row.path}
                placeholder="issue.id"
                className="h-8 font-mono text-xs"
                aria-label="Filter path"
                onChange={(event) => patchRow(index, { path: event.target.value })}
                data-testid={`filter-row-path-${index}`}
              />
              <Select
                items={KIND_ITEMS}
                value={row.kind}
                onValueChange={(next) => {
                  if (typeof next === 'string') {
                    patchRow(index, { kind: next as SubscriptionFilterKind });
                  }
                }}
                aria-label="Filter matcher kind"
              >
                <SelectTrigger size="sm" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  <SelectGroup>
                    {KIND_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Input
                value={row.value}
                placeholder={KIND_PLACEHOLDER[row.kind]}
                className="h-8 font-mono text-xs"
                aria-label="Filter value"
                onChange={(event) => patchRow(index, { value: event.target.value })}
                data-testid={`filter-row-value-${index}`}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="text-muted-foreground"
                aria-label="Remove filter row"
                onClick={() => removeRow(index)}
                data-testid={`filter-row-remove-${index}`}
              >
                <Trash2Icon />
              </Button>
            </div>
          ))}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="self-start"
            onClick={() => onRows([...rows, { ...EMPTY_ROW }])}
            data-testid="filters-add-row"
          >
            <PlusIcon />
            Add filter
          </Button>
        </div>
      )}
      <FieldDescription>
        Dot-path matchers on the event payload: equality, a comma-separated value list, or a glob.
        Invalid JSON matches nothing.
      </FieldDescription>
    </Field>
  );
}
