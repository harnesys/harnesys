import {
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  EVAL_MAX_MEMORY_KEY_CHARS,
  EVAL_MAX_MEMORY_TEXT_CHARS,
} from '@harnesys/contracts';
import { useId } from 'react';
import { Checkbox } from '@/shared/ui/checkbox';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import type { EditableCriterion, EditableMemoryScope } from '../model/suite-draft-types';
import { CommandCriterionFields } from './suite-command-criterion-fields';

function FieldLabel({ children }: { children: string }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

function TextCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  if (criterion.kind === 'text_non_empty') {
    return (
      <p className="text-muted-foreground text-xs">Checks that the final text is non-empty.</p>
    );
  }
  if (criterion.kind === 'text_contains' || criterion.kind === 'text_not_contains') {
    return (
      <div className="grid gap-3 md:grid-cols-[1fr_auto]">
        <label htmlFor={`${baseId}-value`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Value</FieldLabel>
          <Input
            id={`${baseId}-value`}
            value={criterion.value}
            onChange={(event) => onPatch({ value: event.target.value })}
            placeholder="Substring to check"
          />
        </label>
        <div className="flex items-end gap-2 pb-1 text-sm">
          <Checkbox
            checked={criterion.caseSensitive}
            onCheckedChange={(value) => onPatch({ caseSensitive: value === true })}
            aria-label="Case sensitive"
          />
          Case sensitive
        </div>
      </div>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_auto]">
      <label htmlFor={`${baseId}-value`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Exact value</FieldLabel>
        <Input
          id={`${baseId}-value`}
          value={criterion.value}
          onChange={(event) => onPatch({ value: event.target.value })}
          placeholder="Expected final text"
        />
      </label>
      <div className="flex items-end gap-2 pb-1 text-sm">
        <Checkbox
          checked={criterion.trim}
          onCheckedChange={(value) => onPatch({ trim: value === true })}
          aria-label="Trim text"
        />
        Trim whitespace
      </div>
    </div>
  );
}

function FileCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  if (criterion.kind === 'file_exists' || criterion.kind === 'file_changed') {
    return (
      <label htmlFor={`${baseId}-path`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>
          {criterion.kind === 'file_exists'
            ? 'File path (relative)'
            : 'File path (relative, optional — empty means any file)'}
        </FieldLabel>
        <Input
          id={`${baseId}-path`}
          value={criterion.path}
          onChange={(event) => onPatch({ path: event.target.value })}
          placeholder="src/index.ts"
          className="font-mono text-xs"
        />
      </label>
    );
  }
  if (criterion.kind === 'file_contains') {
    return (
      <div className="grid gap-3 md:grid-cols-2">
        <label htmlFor={`${baseId}-path`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>File path (relative)</FieldLabel>
          <Input
            id={`${baseId}-path`}
            value={criterion.path}
            onChange={(event) => onPatch({ path: event.target.value })}
            placeholder="src/index.ts"
            className="font-mono text-xs"
          />
        </label>
        <label htmlFor={`${baseId}-value`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Contains text</FieldLabel>
          <Input
            id={`${baseId}-value`}
            value={criterion.value}
            onChange={(event) => onPatch({ value: event.target.value })}
            placeholder="Expected substring"
          />
        </label>
      </div>
    );
  }
  return (
    <div className="grid gap-3 md:grid-cols-2">
      <label htmlFor={`${baseId}-path`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>File path (relative)</FieldLabel>
        <Input
          id={`${baseId}-path`}
          value={criterion.path}
          onChange={(event) => onPatch({ path: event.target.value })}
          className="font-mono text-xs"
        />
      </label>
      <label htmlFor={`${baseId}-sha`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>SHA-256</FieldLabel>
        <Input
          id={`${baseId}-sha`}
          value={criterion.sha256}
          onChange={(event) => onPatch({ sha256: event.target.value })}
          className="font-mono text-xs"
          placeholder="64 lowercase hex chars"
        />
        <span className="text-muted-foreground text-xs">
          Compare the final file hash with a known 64-character hex digest.
        </span>
      </label>
    </div>
  );
}

function LimitsCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  return (
    <div className="flex flex-col gap-2">
      <p className="text-muted-foreground text-xs">
        Every limit you fill in is evaluated as a pass/fail condition. Leave a field empty to skip
        that limit.
      </p>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <label htmlFor={`${baseId}-steps`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max steps</FieldLabel>
          <Input
            id={`${baseId}-steps`}
            type="number"
            min={1}
            value={criterion.maxSteps}
            onChange={(event) => onPatch({ maxSteps: event.target.value })}
          />
        </label>
        <label htmlFor={`${baseId}-tool-errors`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max tool errors</FieldLabel>
          <Input
            id={`${baseId}-tool-errors`}
            type="number"
            min={0}
            value={criterion.maxToolErrors}
            onChange={(event) => onPatch({ maxToolErrors: event.target.value })}
          />
        </label>
        <label htmlFor={`${baseId}-wall`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max wall time (ms)</FieldLabel>
          <Input
            id={`${baseId}-wall`}
            type="number"
            min={1}
            value={criterion.maxWallTimeMs}
            onChange={(event) => onPatch({ maxWallTimeMs: event.target.value })}
          />
        </label>
        <label htmlFor={`${baseId}-input-tokens`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max input tokens</FieldLabel>
          <Input
            id={`${baseId}-input-tokens`}
            type="number"
            min={1}
            value={criterion.maxInputTokens}
            onChange={(event) => onPatch({ maxInputTokens: event.target.value })}
          />
        </label>
        <label htmlFor={`${baseId}-output-tokens`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max output tokens</FieldLabel>
          <Input
            id={`${baseId}-output-tokens`}
            type="number"
            min={1}
            value={criterion.maxOutputTokens}
            onChange={(event) => onPatch({ maxOutputTokens: event.target.value })}
          />
        </label>
        <label htmlFor={`${baseId}-cost`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Max cost (USD)</FieldLabel>
          <Input
            id={`${baseId}-cost`}
            type="number"
            min={0}
            step="0.01"
            value={criterion.maxCostUsd}
            onChange={(event) => onPatch({ maxCostUsd: event.target.value })}
          />
        </label>
      </div>
    </div>
  );
}

function JudgeCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  return (
    <div className="grid gap-3 md:grid-cols-[1fr_auto]">
      <label htmlFor={`${baseId}-rubric`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Judge rubric</FieldLabel>
        <Textarea
          id={`${baseId}-rubric`}
          value={criterion.rubric}
          onChange={(event) => onPatch({ rubric: event.target.value })}
          className="max-h-56 min-h-24"
          maxLength={EVAL_MAX_JUDGE_RATIONALE_CHARS}
          placeholder="Scoring rubric and required facts"
        />
      </label>
      <label htmlFor={`${baseId}-min-score`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Min score (0–1, optional)</FieldLabel>
        <Input
          id={`${baseId}-min-score`}
          type="number"
          min={0}
          max={1}
          step="0.05"
          value={criterion.minScore}
          onChange={(event) => onPatch({ minScore: event.target.value })}
          placeholder="0.7"
          className="w-32"
        />
      </label>
    </div>
  );
}

const MEMORY_SCOPE_OPTIONS: Array<{ value: EditableMemoryScope; label: string }> = [
  { value: '', label: 'Any scope' },
  { value: 'session', label: 'Session' },
  { value: 'long', label: 'Long-term' },
];

const MEMORY_COUNT_OP_OPTIONS: Array<{ value: 'eq' | 'gte' | 'lte'; label: string }> = [
  { value: 'eq', label: 'Equals (=)' },
  { value: 'gte', label: 'At least (≥)' },
  { value: 'lte', label: 'At most (≤)' },
];

function MemoryCriterionFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const baseId = useId();
  const isCount = criterion.kind === 'memory_count';
  const isHas = criterion.kind === 'memory_has';
  return (
    <div className="flex flex-col gap-3">
      <p className="text-muted-foreground text-xs">
        {isCount
          ? 'Counts stored memories matching the optional scope and key, then compares the count.'
          : 'Matches stored memories by key, text substring, or both. Provide at least one selector.'}
      </p>
      <div className="grid gap-3 md:grid-cols-2">
        {!isCount ? (
          <label htmlFor={`${baseId}-text`} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Text contains</FieldLabel>
            <Input
              id={`${baseId}-text`}
              value={criterion.memoryTextContains}
              onChange={(event) => onPatch({ memoryTextContains: event.target.value })}
              placeholder="Substring in memory text"
              maxLength={EVAL_MAX_MEMORY_TEXT_CHARS}
            />
          </label>
        ) : null}
        <label htmlFor={`${baseId}-key`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>{isCount ? 'Memory key (optional)' : 'Memory key'}</FieldLabel>
          <Input
            id={`${baseId}-key`}
            value={criterion.memoryKey}
            onChange={(event) => onPatch({ memoryKey: event.target.value })}
            placeholder="project-convention"
            className="font-mono text-xs"
            maxLength={EVAL_MAX_MEMORY_KEY_CHARS}
          />
        </label>
        <label htmlFor={`${baseId}-scope`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Scope</FieldLabel>
          <Select
            items={MEMORY_SCOPE_OPTIONS}
            value={criterion.memoryScope}
            onValueChange={(value) => {
              if (value === '' || value === 'session' || value === 'long') {
                onPatch({ memoryScope: value });
              }
            }}
          >
            <SelectTrigger id={`${baseId}-scope`} className="w-full" aria-label="Memory scope">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {MEMORY_SCOPE_OPTIONS.map((option) => (
                <SelectItem key={option.value || 'any'} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        {isHas ? (
          <label htmlFor={`${baseId}-at-least`} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>At least (optional)</FieldLabel>
            <Input
              id={`${baseId}-at-least`}
              type="number"
              min={1}
              value={criterion.memoryAtLeast}
              onChange={(event) => onPatch({ memoryAtLeast: event.target.value })}
              placeholder="1"
            />
          </label>
        ) : null}
        {isCount ? (
          <>
            <label htmlFor={`${baseId}-op`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Comparison</FieldLabel>
              <Select
                items={MEMORY_COUNT_OP_OPTIONS}
                value={criterion.memoryOp}
                onValueChange={(value) => {
                  if (value === 'eq' || value === 'gte' || value === 'lte') {
                    onPatch({ memoryOp: value });
                  }
                }}
              >
                <SelectTrigger
                  id={`${baseId}-op`}
                  className="w-full"
                  aria-label="Memory count comparison"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent align="start">
                  {MEMORY_COUNT_OP_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </label>
            <label htmlFor={`${baseId}-count`} className="flex flex-col gap-1.5 text-sm">
              <FieldLabel>Count value</FieldLabel>
              <Input
                id={`${baseId}-count`}
                type="number"
                min={0}
                value={criterion.memoryCountValue}
                onChange={(event) => onPatch({ memoryCountValue: event.target.value })}
                placeholder="1"
              />
            </label>
          </>
        ) : null}
        <label htmlFor={`${baseId}-after-turn`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>After turn (optional)</FieldLabel>
          <Input
            id={`${baseId}-after-turn`}
            type="number"
            min={1}
            value={criterion.afterTurn}
            onChange={(event) => onPatch({ afterTurn: event.target.value })}
            placeholder="Final turn"
          />
          <span className="text-muted-foreground text-xs">
            Evaluate this memory check after a specific 1-based user turn. Leave empty for the final
            turn.
          </span>
        </label>
      </div>
    </div>
  );
}

export function CriterionSpecificFields({
  criterion,
  onPatch,
}: {
  criterion: EditableCriterion;
  onPatch: (patch: Partial<EditableCriterion>) => void;
}) {
  const finalJsonId = useId();
  if (
    criterion.kind === 'text_non_empty' ||
    criterion.kind === 'text_contains' ||
    criterion.kind === 'text_not_contains' ||
    criterion.kind === 'text_equals'
  ) {
    return <TextCriterionFields criterion={criterion} onPatch={onPatch} />;
  }
  if (criterion.kind === 'final_json') {
    return (
      <label htmlFor={finalJsonId} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>JSON schema</FieldLabel>
        <Textarea
          id={finalJsonId}
          value={criterion.jsonSchema}
          onChange={(event) => onPatch({ jsonSchema: event.target.value })}
          className="max-h-56 min-h-28 font-mono text-xs"
          spellCheck={false}
          placeholder='{"type":"object","properties":{},"required":[]}'
        />
        <span className="text-muted-foreground text-xs">
          The final reply must parse as JSON matching this restricted schema (type, properties,
          required, items, enum, additionalProperties).
        </span>
      </label>
    );
  }
  if (
    criterion.kind === 'file_exists' ||
    criterion.kind === 'file_changed' ||
    criterion.kind === 'file_contains' ||
    criterion.kind === 'file_sha256'
  ) {
    return <FileCriterionFields criterion={criterion} onPatch={onPatch} />;
  }
  if (criterion.kind === 'command') {
    return <CommandCriterionFields criterion={criterion} onPatch={onPatch} />;
  }
  if (criterion.kind === 'limits') {
    return <LimitsCriterionFields criterion={criterion} onPatch={onPatch} />;
  }
  if (
    criterion.kind === 'memory_has' ||
    criterion.kind === 'memory_absent' ||
    criterion.kind === 'memory_count'
  ) {
    return <MemoryCriterionFields criterion={criterion} onPatch={onPatch} />;
  }
  return <JudgeCriterionFields criterion={criterion} onPatch={onPatch} />;
}
