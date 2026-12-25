import {
  EVAL_MAX_CRITERIA_PER_CASE,
  EVAL_MAX_PROMPT_CHARS,
  type EvalSuiteSourceKind,
} from '@harnesys/contracts';
import {
  ArrowDownIcon,
  ArrowUpIcon,
  ChevronDownIcon,
  CopyIcon,
  PlusIcon,
  Trash2Icon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import {
  CRITERION_KIND_OPTIONS,
  duplicateEditableCriterion,
  newEditableCriterion,
  newEditableTurn,
} from '../model/suite-draft-factories';
import type {
  EditableCase,
  EditableCriterion,
  EditableCriterionKind,
} from '../model/suite-draft-types';
import { SuiteCaseDetails } from './suite-case-details';
import { SuiteCriterionEditor } from './suite-criterion-editor';
import { FieldLabel } from './suite-field-label';
import { MEMORY_ISOLATION_HINT, MemoryIsolationSelect } from './suite-memory-isolation-field';
import { SuiteTurnsEditor } from './suite-turns-editor';
import { SuiteWorkspaceEditor } from './suite-workspace-editor';

function workspaceBadge(caseDraft: EditableCase): string {
  if (caseDraft.workspaceKind === 'fixture') {
    const count = caseDraft.fixtureFiles.length;
    return `${count} fixture ${count === 1 ? 'file' : 'files'}`;
  }
  if (caseDraft.workspaceKind === 'workspaceRef') {
    return 'folder workspace';
  }
  return 'no workspace';
}

export function SuiteCaseEditor({
  caseDraft,
  index,
  total,
  sourceKind,
  open,
  onOpenChange,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
  onDuplicate,
}: {
  caseDraft: EditableCase;
  index: number;
  total: number;
  sourceKind: EvalSuiteSourceKind;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (next: EditableCase) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onDuplicate: () => void;
}) {
  const baseId = useId();
  const [newKind, setNewKind] = useState<EditableCriterionKind>('text_non_empty');
  const [lastAddedCriterionKey, setLastAddedCriterionKey] = useState<string | null>(null);
  const existingIds = caseDraft.criteria.map((criterion) => criterion.id);
  const patch = (next: Partial<EditableCase>) => onChange({ ...caseDraft, ...next });

  const updateCriterion = (key: string, next: EditableCriterion) => {
    patch({
      criteria: caseDraft.criteria.map((criterion) => (criterion.key === key ? next : criterion)),
    });
  };

  const addCriterion = () => {
    if (caseDraft.criteria.length >= EVAL_MAX_CRITERIA_PER_CASE) {
      return;
    }
    const created = newEditableCriterion(newKind, existingIds);
    setLastAddedCriterionKey(created.key);
    patch({
      criteria: [...caseDraft.criteria, created],
    });
  };

  const duplicateCriterion = (criterion: EditableCriterion) => {
    if (caseDraft.criteria.length >= EVAL_MAX_CRITERIA_PER_CASE) {
      return;
    }
    const copy = duplicateEditableCriterion(criterion, existingIds);
    setLastAddedCriterionKey(copy.key);
    patch({ criteria: [...caseDraft.criteria, copy] });
  };

  const hasCommands = caseDraft.criteria.some((criterion) => criterion.kind === 'command');

  const switchToSingle = () => {
    const seed = caseDraft.turns.find((turn) => turn.text.trim().length > 0)?.text ?? '';
    patch({
      promptMode: 'single',
      ...(caseDraft.prompt.trim().length === 0 && seed.length > 0 ? { prompt: seed } : {}),
    });
  };

  const switchToTurns = () => {
    patch({
      promptMode: 'turns',
      ...(caseDraft.turns.length === 0 ? { turns: [newEditableTurn(caseDraft.prompt)] } : {}),
    });
  };

  return (
    <section className="rounded-xl border bg-card/40" data-testid={`suite-case-editor-${index}`}>
      <div className="flex items-start gap-1 p-2.5">
        <button
          type="button"
          className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-1 py-1 text-left outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring/50"
          aria-expanded={open}
          onClick={() => onOpenChange(!open)}
        >
          <ChevronDownIcon
            className={cn(
              'mt-0.5 size-3.5 shrink-0 text-muted-foreground transition-transform',
              !open && '-rotate-90',
            )}
          />
          <span className="flex min-w-0 flex-1 flex-col gap-1">
            <span className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="font-medium text-sm">
                {index + 1}. {caseDraft.title.trim() || 'Untitled case'}
              </span>
              <span className="font-mono text-muted-foreground text-xs">
                {caseDraft.id || 'no id'}
              </span>
            </span>
            <span className="flex flex-wrap items-center gap-1.5">
              <Badge variant="outline" className="text-muted-foreground">
                {caseDraft.criteria.length} {caseDraft.criteria.length === 1 ? 'check' : 'checks'}
              </Badge>
              <Badge variant="outline" className="text-muted-foreground">
                {workspaceBadge(caseDraft)}
              </Badge>
              {hasCommands ? (
                <Badge
                  variant="outline"
                  className="border-status-warn/30 bg-status-warn/10 text-status-warn"
                >
                  runs command
                </Badge>
              ) : null}
            </span>
          </span>
        </button>
        <div className="flex shrink-0 items-center gap-0.5">
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Move case up"
            aria-label={`Move case ${index + 1} up`}
            disabled={index === 0}
            onClick={onMoveUp}
          >
            <ArrowUpIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Move case down"
            aria-label={`Move case ${index + 1} down`}
            disabled={index === total - 1}
            onClick={onMoveDown}
          >
            <ArrowDownIcon />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            title="Duplicate case"
            aria-label={`Duplicate case ${index + 1}`}
            onClick={onDuplicate}
          >
            <CopyIcon />
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="icon-xs"
            title={total <= 1 ? 'A suite needs at least one case' : 'Remove case'}
            aria-label={`Remove case ${index + 1}`}
            disabled={total <= 1}
            onClick={onRemove}
          >
            <Trash2Icon />
          </Button>
        </div>
      </div>

      {open ? (
        <div className="flex flex-col gap-4 border-t p-3">
          <div className="flex flex-col gap-1.5 text-sm">
            <label htmlFor={`${baseId}-title`}>
              <FieldLabel>Title</FieldLabel>
            </label>
            <Input
              id={`${baseId}-title`}
              value={caseDraft.title}
              onChange={(event) => patch({ title: event.target.value })}
              placeholder="Short case title"
              maxLength={200}
            />
          </div>
          <div className="flex flex-col gap-1.5 text-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <FieldLabel>Prompt</FieldLabel>
              <div className="flex items-center gap-0.5 rounded-lg border p-0.5">
                <Button
                  type="button"
                  size="xs"
                  variant={caseDraft.promptMode === 'single' ? 'secondary' : 'ghost'}
                  aria-pressed={caseDraft.promptMode === 'single'}
                  onClick={switchToSingle}
                >
                  Single prompt
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant={caseDraft.promptMode === 'turns' ? 'secondary' : 'ghost'}
                  aria-pressed={caseDraft.promptMode === 'turns'}
                  onClick={switchToTurns}
                >
                  Multi-turn
                </Button>
              </div>
            </div>
            {caseDraft.promptMode === 'single' ? (
              <>
                <label htmlFor={`${baseId}-prompt`} className="sr-only">
                  Prompt
                </label>
                <Textarea
                  id={`${baseId}-prompt`}
                  value={caseDraft.prompt}
                  onChange={(event) => patch({ prompt: event.target.value })}
                  className="max-h-64 min-h-28"
                  maxLength={EVAL_MAX_PROMPT_CHARS}
                  placeholder="Prompt sent to every variant for this case"
                />
              </>
            ) : (
              <SuiteTurnsEditor turns={caseDraft.turns} onChange={(turns) => patch({ turns })} />
            )}
            <span className="text-muted-foreground text-xs">
              Be specific about the expected answer or workspace changes.
            </span>
          </div>

          <div className="flex max-w-sm flex-col gap-1.5 text-sm">
            <label htmlFor={`${baseId}-memory`}>
              <FieldLabel>Memory isolation</FieldLabel>
            </label>
            <MemoryIsolationSelect
              id={`${baseId}-memory`}
              value={caseDraft.memory}
              allowInherit
              onChange={(memory) => patch({ memory })}
            />
            <span className="text-muted-foreground text-xs">
              {MEMORY_ISOLATION_HINT} Overrides the suite default for this case.
            </span>
          </div>

          <div className="flex flex-col gap-3 border-t pt-3">
            <span className="font-medium text-sm">Workspace</span>
            <SuiteWorkspaceEditor caseDraft={caseDraft} onChange={patch} />
          </div>

          <div className="flex flex-col gap-3 border-t pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-medium text-sm">
                Checks ({caseDraft.criteria.length}/{EVAL_MAX_CRITERIA_PER_CASE})
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Select
                  items={CRITERION_KIND_OPTIONS.filter(
                    (option) => sourceKind !== 'imported' || option.value !== 'command',
                  )}
                  value={newKind}
                  onValueChange={(value) => {
                    if (typeof value === 'string') {
                      setNewKind(value as EditableCriterionKind);
                    }
                  }}
                >
                  <SelectTrigger className="w-56" aria-label="New check type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent align="start">
                    {CRITERION_KIND_OPTIONS.filter(
                      (option) => sourceKind !== 'imported' || option.value !== 'command',
                    ).map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={caseDraft.criteria.length >= EVAL_MAX_CRITERIA_PER_CASE}
                  onClick={addCriterion}
                >
                  <PlusIcon />
                  Add check
                </Button>
              </div>
            </div>
            {sourceKind === 'imported' ? (
              <p className="text-muted-foreground text-xs">
                Imported suites cannot add command checks. Duplicate or edit existing checks freely.
              </p>
            ) : null}
            {caseDraft.criteria.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-muted-foreground text-xs">
                No checks yet. Without checks the trial has no automatic score and relies on run
                status and the manual verdict.
              </p>
            ) : null}
            <div className="flex flex-col gap-2">
              {caseDraft.criteria.map((criterion, criterionIndex) => (
                <SuiteCriterionEditor
                  key={criterion.key}
                  criterion={criterion}
                  index={criterionIndex}
                  existingIds={existingIds}
                  sourceKind={sourceKind}
                  defaultOpen={criterion.key === lastAddedCriterionKey}
                  onChange={(next) => updateCriterion(criterion.key, next)}
                  onRemove={() =>
                    patch({
                      criteria: caseDraft.criteria.filter((item) => item.key !== criterion.key),
                    })
                  }
                  onDuplicate={() => duplicateCriterion(criterion)}
                />
              ))}
            </div>
          </div>

          <SuiteCaseDetails caseDraft={caseDraft} onChange={patch} />
        </div>
      ) : null}
    </section>
  );
}
