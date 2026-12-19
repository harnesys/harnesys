import { useId } from 'react';
import { Input } from '@/shared/ui/input';
import type { EditableCase } from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';
import { SuiteListField } from './suite-list-field';

export function SuiteCaseDetails({
  caseDraft,
  onChange,
}: {
  caseDraft: EditableCase;
  onChange: (patch: Partial<EditableCase>) => void;
}) {
  const baseId = useId();
  return (
    <details className="rounded-lg border bg-muted/10 px-3 py-2">
      <summary className="cursor-pointer font-medium text-sm">
        Case details, tags and limits
      </summary>
      <div className="mt-3 flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-1.5 text-sm">
            <label htmlFor={`${baseId}-id`}>
              <FieldLabel>Case id</FieldLabel>
            </label>
            <Input
              id={`${baseId}-id`}
              value={caseDraft.id}
              onChange={(event) => onChange({ id: event.target.value })}
              placeholder="case-id"
              className="font-mono text-xs"
            />
            <span className="text-muted-foreground text-xs">
              Lowercase letters, digits, dashes or underscores. Used in reports and exports.
            </span>
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Tags</FieldLabel>
            <SuiteListField
              value={caseDraft.tags}
              onChange={(tags) => onChange({ tags })}
              placeholder="bugfix, javascript"
              maxItems={20}
              ariaLabel="Case tags"
            />
          </div>
        </div>
        <div className="flex flex-col gap-2">
          <span className="font-medium text-sm">Case limits (optional)</span>
          <div className="grid gap-3 sm:grid-cols-3">
            <label htmlFor={`${baseId}-max-wall`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Max wall time (ms)</FieldLabel>
              <Input
                id={`${baseId}-max-wall`}
                type="number"
                min={1}
                value={caseDraft.limits.maxWallTimeMs}
                onChange={(event) =>
                  onChange({
                    limits: { ...caseDraft.limits, maxWallTimeMs: event.target.value },
                  })
                }
                placeholder="No limit"
              />
            </label>
            <label htmlFor={`${baseId}-max-steps`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Max steps</FieldLabel>
              <Input
                id={`${baseId}-max-steps`}
                type="number"
                min={1}
                value={caseDraft.limits.maxSteps}
                onChange={(event) =>
                  onChange({ limits: { ...caseDraft.limits, maxSteps: event.target.value } })
                }
                placeholder="No limit"
              />
            </label>
            <label htmlFor={`${baseId}-max-cost`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Max cost (USD)</FieldLabel>
              <Input
                id={`${baseId}-max-cost`}
                type="number"
                min={0}
                step="0.01"
                value={caseDraft.limits.maxCostUsd}
                onChange={(event) =>
                  onChange({ limits: { ...caseDraft.limits, maxCostUsd: event.target.value } })
                }
                placeholder="No limit"
              />
            </label>
          </div>
          <span className="text-muted-foreground text-xs">
            Case limits bound the whole trial run, including retries and timeouts. Add a “Resource
            limits met” check if exceeding a limit should also fail the score.
          </span>
        </div>
      </div>
    </details>
  );
}
