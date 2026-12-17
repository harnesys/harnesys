import { EVAL_MAX_CRITERIA_PER_CASE } from '@harnesys/contracts';
import { ArrowDownIcon, ArrowUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Textarea } from '@/shared/ui/textarea';
import { CRITERION_KIND_OPTIONS, newEditableCriterion } from '../model/suite-draft-factories';
import type {
  EditableCase,
  EditableCriterion,
  EditableCriterionKind,
  EditableWorkspaceKind,
} from '../model/suite-draft-types';
import { SuiteCriterionEditor } from './suite-criterion-editor';
import { SuiteFixtureFilesEditor } from './suite-fixture-files-editor';

const WORKSPACE_OPTIONS: Array<{ value: EditableWorkspaceKind; label: string }> = [
  { value: 'none', label: 'No workspace' },
  { value: 'fixture', label: 'Inline fixture files' },
  { value: 'workspaceRef', label: 'Workspace reference (folder)' },
];

function FieldLabel({ children }: { children: string }) {
  return (
    <span className="font-medium text-muted-foreground text-xs uppercase tracking-wide">
      {children}
    </span>
  );
}

export function SuiteCaseEditor({
  caseDraft,
  index,
  total,
  onChange,
  onRemove,
  onMoveUp,
  onMoveDown,
}: {
  caseDraft: EditableCase;
  index: number;
  total: number;
  onChange: (next: EditableCase) => void;
  onRemove: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
}) {
  const baseId = useId();
  const [newKind, setNewKind] = useState<EditableCriterionKind>('text_non_empty');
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
    patch({
      criteria: [...caseDraft.criteria, newEditableCriterion(newKind, existingIds)],
    });
  };

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border bg-card/40 p-3"
      data-testid={`suite-case-editor-${index}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">Case {index + 1}</span>
        <span className="font-mono text-muted-foreground text-xs">{caseDraft.id || 'no id'}</span>
        <span className="min-w-0 flex-1" />
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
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
          size="icon-sm"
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
          size="icon-sm"
          title={total <= 1 ? 'A suite needs at least one case' : 'Remove case'}
          aria-label={`Remove case ${index + 1}`}
          disabled={total <= 1}
          onClick={onRemove}
        >
          <Trash2Icon />
        </Button>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        <label htmlFor={`${baseId}-id`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Case id (slug)</FieldLabel>
          <Input
            id={`${baseId}-id`}
            value={caseDraft.id}
            onChange={(event) => patch({ id: event.target.value })}
            placeholder="case-id"
            className="font-mono text-xs"
          />
        </label>
        <label htmlFor={`${baseId}-title`} className="flex flex-col gap-1.5 text-sm">
          <FieldLabel>Title</FieldLabel>
          <Input
            id={`${baseId}-title`}
            value={caseDraft.title}
            onChange={(event) => patch({ title: event.target.value })}
            placeholder="Short case title"
          />
        </label>
      </div>
      <label htmlFor={`${baseId}-prompt`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Prompt</FieldLabel>
        <Textarea
          id={`${baseId}-prompt`}
          value={caseDraft.prompt}
          onChange={(event) => patch({ prompt: event.target.value })}
          className="max-h-64 min-h-24"
          placeholder="Prompt sent to every variant for this case"
        />
      </label>
      <label htmlFor={`${baseId}-tags`} className="flex flex-col gap-1.5 text-sm">
        <FieldLabel>Tags (comma-separated)</FieldLabel>
        <Input
          id={`${baseId}-tags`}
          value={caseDraft.tags}
          onChange={(event) => patch({ tags: event.target.value })}
          placeholder="bugfix, javascript"
        />
      </label>

      <section className="flex flex-col gap-3 rounded-lg border p-3">
        <label htmlFor={`${baseId}-workspace`} className="flex max-w-sm flex-col gap-1.5 text-sm">
          <FieldLabel>Workspace</FieldLabel>
          <Select
            items={WORKSPACE_OPTIONS}
            value={caseDraft.workspaceKind}
            onValueChange={(value) => {
              if (value === 'none' || value === 'fixture' || value === 'workspaceRef') {
                patch({ workspaceKind: value });
              }
            }}
          >
            <SelectTrigger
              id={`${baseId}-workspace`}
              className="w-full"
              aria-label={`Case ${index + 1} workspace kind`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              {WORKSPACE_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
        {caseDraft.workspaceKind === 'fixture' ? (
          <SuiteFixtureFilesEditor
            files={caseDraft.fixtureFiles}
            onChange={(fixtureFiles) => patch({ fixtureFiles })}
          />
        ) : null}
        {caseDraft.workspaceKind === 'workspaceRef' ? (
          <label htmlFor={`${baseId}-workspace-ref`} className="flex flex-col gap-1.5 text-sm">
            <FieldLabel>Workspace ref JSON</FieldLabel>
            <Textarea
              id={`${baseId}-workspace-ref`}
              value={caseDraft.workspaceRefJson}
              onChange={(event) => patch({ workspaceRefJson: event.target.value })}
              className="max-h-40 min-h-24 font-mono text-xs"
              spellCheck={false}
            />
            <span className="text-muted-foreground text-xs">
              Folder refs copy regular files into a fresh trial workspace; source and worktree refs
              are rejected in this version.
            </span>
          </label>
        ) : null}
      </section>

      <section className="flex flex-col gap-3 rounded-lg border p-3">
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
                patch({ limits: { ...caseDraft.limits, maxWallTimeMs: event.target.value } })
              }
              placeholder="None"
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
                patch({ limits: { ...caseDraft.limits, maxSteps: event.target.value } })
              }
              placeholder="None"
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
                patch({ limits: { ...caseDraft.limits, maxCostUsd: event.target.value } })
              }
              placeholder="None"
            />
          </label>
        </div>
      </section>

      <section className="flex flex-col gap-3 rounded-lg border p-3">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <span className="font-medium text-sm">
            Criteria ({caseDraft.criteria.length}/{EVAL_MAX_CRITERIA_PER_CASE})
          </span>
          <div className="flex flex-wrap items-end gap-2">
            <Select
              items={CRITERION_KIND_OPTIONS}
              value={newKind}
              onValueChange={(value) => {
                if (typeof value === 'string') {
                  setNewKind(value as EditableCriterionKind);
                }
              }}
            >
              <SelectTrigger className="w-52" aria-label="New criterion kind">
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
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={caseDraft.criteria.length >= EVAL_MAX_CRITERIA_PER_CASE}
              onClick={addCriterion}
            >
              <PlusIcon />
              Add criterion
            </Button>
          </div>
        </div>
        {caseDraft.criteria.length === 0 ? (
          <p className="text-muted-foreground text-xs">
            No criteria yet. Without criteria the trial has no automatic score and relies on run
            status and manual verdict.
          </p>
        ) : null}
        {caseDraft.criteria.map((criterion, criterionIndex) => (
          <SuiteCriterionEditor
            key={criterion.key}
            criterion={criterion}
            index={criterionIndex}
            existingIds={existingIds}
            onChange={(next) => updateCriterion(criterion.key, next)}
            onRemove={() =>
              patch({
                criteria: caseDraft.criteria.filter((item) => item.key !== criterion.key),
              })
            }
          />
        ))}
      </section>
    </section>
  );
}
