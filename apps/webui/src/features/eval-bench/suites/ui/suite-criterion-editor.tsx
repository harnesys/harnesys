import type { EvalSuiteSourceKind } from '@harnesys/contracts';
import { ChevronDownIcon, CopyIcon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import {
  CRITERION_KIND_OPTIONS,
  criterionKindLabel,
  withCriterionKind,
} from '../model/suite-draft-factories';
import type { EditableCriterion, EditableCriterionKind } from '../model/suite-draft-types';
import { CriterionSpecificFields } from './suite-criterion-fields';
import { FieldLabel } from './suite-field-label';

export function SuiteCriterionEditor({
  criterion,
  index,
  existingIds,
  sourceKind,
  defaultOpen = false,
  onChange,
  onRemove,
  onDuplicate,
}: {
  criterion: EditableCriterion;
  index: number;
  existingIds: readonly string[];
  sourceKind: EvalSuiteSourceKind;
  defaultOpen?: boolean;
  onChange: (next: EditableCriterion) => void;
  onRemove: () => void;
  onDuplicate: () => void;
}) {
  const baseId = useId();
  const [open, setOpen] = useState(defaultOpen);
  const onPatch = (patch: Partial<EditableCriterion>) => onChange({ ...criterion, ...patch });
  const kindOptions =
    sourceKind === 'imported'
      ? CRITERION_KIND_OPTIONS.filter((option) => option.value !== 'command')
      : CRITERION_KIND_OPTIONS;
  return (
    <section className="rounded-lg border bg-card/50" data-testid={`suite-criterion-${index}`}>
      <div className="flex items-center gap-1 p-2">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1 py-1 text-left outline-none hover:bg-muted/50 focus-visible:ring-2 focus-visible:ring-ring/50"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDownIcon
            className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? '' : '-rotate-90'}`}
          />
          <span className="truncate font-medium text-sm">{criterionKindLabel(criterion.kind)}</span>
          <span className="truncate font-mono text-muted-foreground text-xs">
            {criterion.id || 'no id'}
          </span>
          {criterion.required ? (
            <Badge variant="outline" className="text-muted-foreground">
              required
            </Badge>
          ) : (
            <Badge variant="outline" className="text-muted-foreground">
              optional
            </Badge>
          )}
          {criterion.weight.trim().length > 0 ? (
            <Badge variant="outline" className="text-muted-foreground">
              weight {criterion.weight}
            </Badge>
          ) : null}
          {criterion.kind === 'command' ? (
            <Badge
              variant="outline"
              className="border-status-warn/30 bg-status-warn/10 text-status-warn"
            >
              runs command
            </Badge>
          ) : null}
          {criterion.kind.startsWith('memory_') && criterion.afterTurn.trim().length > 0 ? (
            <Badge variant="outline" className="text-muted-foreground">
              after turn {criterion.afterTurn}
            </Badge>
          ) : null}
        </button>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          title="Duplicate check"
          aria-label={`Duplicate check ${index + 1}`}
          onClick={onDuplicate}
        >
          <CopyIcon />
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="icon-xs"
          title={`Remove check ${index + 1}`}
          aria-label={`Remove check ${criterionKindLabel(criterion.kind)}`}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      {open ? (
        <div className="flex flex-col gap-3 border-t p-3">
          <div className="flex flex-wrap items-end gap-2">
            <label
              htmlFor={`${baseId}-kind`}
              className="flex min-w-48 flex-1 flex-col gap-1.5 text-sm"
            >
              <FieldLabel>Check type</FieldLabel>
              <Select
                items={kindOptions}
                value={criterion.kind}
                onValueChange={(value) => {
                  if (typeof value === 'string') {
                    onChange(
                      withCriterionKind(criterion, value as EditableCriterionKind, existingIds),
                    );
                  }
                }}
              >
                <SelectTrigger
                  id={`${baseId}-kind`}
                  className="w-full"
                  aria-label={`Check ${index + 1} type`}
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {kindOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label
              htmlFor={`${baseId}-id`}
              className="flex min-w-36 flex-1 flex-col gap-1.5 text-sm"
            >
              <FieldLabel>Check id</FieldLabel>
              <Input
                id={`${baseId}-id`}
                value={criterion.id}
                onChange={(event) => onPatch({ id: event.target.value })}
                placeholder="criterion_id"
                className="font-mono text-xs"
              />
            </label>
            <label htmlFor={`${baseId}-weight`} className="flex w-24 flex-col gap-1.5 text-sm">
              <FieldLabel>Weight</FieldLabel>
              <Input
                id={`${baseId}-weight`}
                type="number"
                min={0}
                step="0.1"
                value={criterion.weight}
                onChange={(event) => onPatch({ weight: event.target.value })}
                placeholder="1"
              />
            </label>
            <div className="flex items-center gap-1.5 pb-1 text-sm">
              <Checkbox
                checked={criterion.required}
                onCheckedChange={(value) => onPatch({ required: value === true })}
                aria-label="Required check"
              />
              Required
            </div>
          </div>
          <CriterionSpecificFields criterion={criterion} onPatch={onPatch} />
        </div>
      ) : null}
    </section>
  );
}
