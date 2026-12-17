import { Trash2Icon } from 'lucide-react';
import { useId } from 'react';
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

function FieldLabel({ children }: { children: string }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

export function SuiteCriterionEditor({
  criterion,
  index,
  existingIds,
  onChange,
  onRemove,
}: {
  criterion: EditableCriterion;
  index: number;
  existingIds: readonly string[];
  onChange: (next: EditableCriterion) => void;
  onRemove: () => void;
}) {
  const baseId = useId();
  const onPatch = (patch: Partial<EditableCriterion>) => onChange({ ...criterion, ...patch });
  return (
    <section className="flex flex-col gap-3 rounded-lg border bg-muted/10 p-3">
      <div className="flex flex-wrap items-end gap-2">
        <label htmlFor={`${baseId}-kind`} className="flex min-w-44 flex-col gap-1.5 text-sm">
          <FieldLabel>Kind</FieldLabel>
          <Select
            items={CRITERION_KIND_OPTIONS}
            value={criterion.kind}
            onValueChange={(value) => {
              if (typeof value === 'string') {
                onChange(withCriterionKind(criterion, value as EditableCriterionKind, existingIds));
              }
            }}
          >
            <SelectTrigger
              id={`${baseId}-kind`}
              className="w-full"
              aria-label={`Criterion ${index + 1} kind`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {CRITERION_KIND_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        <label htmlFor={`${baseId}-id`} className="flex min-w-40 flex-1 flex-col gap-1.5 text-sm">
          <FieldLabel>ID</FieldLabel>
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
            aria-label="Required criterion"
          />
          Required
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          title={`Remove criterion ${index + 1}`}
          aria-label={`Remove criterion ${criterionKindLabel(criterion.kind)}`}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      <CriterionSpecificFields criterion={criterion} onPatch={onPatch} />
    </section>
  );
}
