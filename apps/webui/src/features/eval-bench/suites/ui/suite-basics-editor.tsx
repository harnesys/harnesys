import { EVAL_MAX_REPEATS } from '@harnesys/contracts';
import { useId } from 'react';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { EditableSuiteDraft } from '../model/suite-draft-types';
import { FieldLabel } from './suite-field-label';
import { SuiteListField } from './suite-list-field';
import { MEMORY_ISOLATION_HINT, MemoryIsolationSelect } from './suite-memory-isolation-field';

const REPEAT_OPTIONS = Array.from({ length: EVAL_MAX_REPEATS }, (_, index) => {
  const value = String(index + 1);
  return { value, label: value === '1' ? '1 repeat' : `${value} repeats` };
});

export function SuiteBasicsEditor({
  draft,
  onChange,
}: {
  draft: EditableSuiteDraft;
  onChange: (next: EditableSuiteDraft) => void;
}) {
  const nameId = useId();
  const descriptionId = useId();
  const tagsId = useId();
  const repeatsId = useId();
  const memoryId = useId();
  return (
    <div className="flex flex-col gap-4" data-testid="suite-basics-editor">
      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <label htmlFor={nameId} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Name</FieldLabel>
          <Input
            id={nameId}
            value={draft.name}
            onChange={(event) => onChange({ ...draft, name: event.target.value })}
            placeholder="Suite name"
            maxLength={120}
            autoFocus={draft.name.length === 0}
          />
          <span className="text-muted-foreground text-xs">
            Shown in the suite library, experiment setup and scorecards.
          </span>
        </label>
        <label htmlFor={repeatsId} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Default repeats</FieldLabel>
          <Select
            items={REPEAT_OPTIONS}
            value={draft.defaultRepeats}
            onValueChange={(value) => {
              if (typeof value === 'string') {
                onChange({ ...draft, defaultRepeats: value });
              }
            }}
          >
            <SelectTrigger id={repeatsId} className="w-36" aria-label="Default repeats">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {REPEAT_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <span className="text-muted-foreground text-xs">Each case runs this many times.</span>
        </label>
      </div>
      <label htmlFor={descriptionId} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Description</FieldLabel>
        <Textarea
          id={descriptionId}
          value={draft.description}
          onChange={(event) => onChange({ ...draft, description: event.target.value })}
          className="max-h-40 min-h-20"
          maxLength={4000}
          placeholder="What this suite evaluates and how to interpret the results"
        />
      </label>
      <div className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Tags</FieldLabel>
        <SuiteListField
          id={tagsId}
          value={draft.tags}
          onChange={(tags) => onChange({ ...draft, tags })}
          placeholder="text, format, deterministic"
          maxItems={20}
          ariaLabel="Suite tags"
        />
        <span className="text-muted-foreground text-xs">
          Press Enter or comma to add a tag. Tags help filter suites in the library.
        </span>
      </div>
      <label htmlFor={memoryId} className="flex max-w-sm flex-col gap-1.5 text-sm">
        <FieldLabel>Memory isolation</FieldLabel>
        <MemoryIsolationSelect
          id={memoryId}
          value={draft.memory}
          allowInherit={false}
          onChange={(memory) => onChange({ ...draft, memory })}
        />
        <span className="text-muted-foreground text-xs">
          {MEMORY_ISOLATION_HINT} Cases can override this default.
        </span>
      </label>
    </div>
  );
}
