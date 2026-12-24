import { EVAL_MAX_CASES_PER_SUITE, type EvalSuiteSourceKind } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { duplicateEditableCase, newEditableCase } from '../model/suite-draft-factories';
import type { EditableCase } from '../model/suite-draft-types';
import { SuiteCaseEditor } from './suite-case-editor';

export function SuiteCasesEditor({
  cases,
  sourceKind,
  focusCaseIndex,
  focusCaseNonce,
  onChange,
}: {
  cases: EditableCase[];
  sourceKind: EvalSuiteSourceKind;
  focusCaseIndex?: number | null;
  focusCaseNonce?: number;
  onChange: (next: EditableCase[]) => void;
}) {
  const [openKeys, setOpenKeys] = useState<Set<string>>(() =>
    cases.length === 1 && cases[0] ? new Set([cases[0].key]) : new Set(),
  );
  const existingIds = cases.map((item) => item.id);
  const focusKey =
    focusCaseIndex === null || focusCaseIndex === undefined
      ? undefined
      : cases[focusCaseIndex]?.key;

  useEffect(() => {
    if (!focusKey || (focusCaseNonce !== undefined && focusCaseNonce < 0)) {
      return;
    }
    setOpenKeys((current) => {
      if (current.has(focusKey)) {
        return current;
      }
      const next = new Set(current);
      next.add(focusKey);
      return next;
    });
  }, [focusKey, focusCaseNonce]);

  const setCaseOpen = (key: string, open: boolean) => {
    setOpenKeys((current) => {
      const next = new Set(current);
      if (open) {
        next.add(key);
      } else {
        next.delete(key);
      }
      return next;
    });
  };

  const updateCase = (key: string, next: EditableCase) => {
    onChange(cases.map((item) => (item.key === key ? next : item)));
  };

  const removeCase = (key: string) => {
    if (cases.length <= 1) {
      return;
    }
    onChange(cases.filter((item) => item.key !== key));
    setOpenKeys((current) => {
      if (!current.has(key)) {
        return current;
      }
      const next = new Set(current);
      next.delete(key);
      return next;
    });
  };

  const moveCase = (index: number, direction: -1 | 1) => {
    const target = index + direction;
    const item = cases[index];
    const swap = cases[target];
    if (!item || !swap) {
      return;
    }
    const next = [...cases];
    next[index] = swap;
    next[target] = item;
    onChange(next);
  };

  const addCase = () => {
    if (cases.length >= EVAL_MAX_CASES_PER_SUITE) {
      return;
    }
    const created = newEditableCase(cases.length + 1, existingIds);
    onChange([...cases, created]);
    setOpenKeys((current) => new Set(current).add(created.key));
  };

  const duplicateCase = (index: number) => {
    if (cases.length >= EVAL_MAX_CASES_PER_SUITE) {
      return;
    }
    const source = cases[index];
    if (!source) {
      return;
    }
    const copy = duplicateEditableCase(source, existingIds);
    const next = [...cases];
    next.splice(index + 1, 0, copy);
    onChange(next);
    setOpenKeys((current) => new Set(current).add(copy.key));
  };

  return (
    <div className="flex flex-col gap-3" data-testid="suite-cases-editor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col gap-0.5">
          <span className="font-medium text-sm">
            Cases ({cases.length}/{EVAL_MAX_CASES_PER_SUITE})
          </span>
          <span className="text-muted-foreground text-xs">
            Cases run in this order. Open a case to edit its prompt or turns, workspace and checks.
          </span>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={cases.length >= EVAL_MAX_CASES_PER_SUITE}
          onClick={addCase}
        >
          <PlusIcon />
          Add case
        </Button>
      </div>
      <div className="flex flex-col gap-2.5">
        {cases.map((item, index) => (
          <SuiteCaseEditor
            key={item.key}
            caseDraft={item}
            index={index}
            total={cases.length}
            sourceKind={sourceKind}
            open={openKeys.has(item.key)}
            onOpenChange={(open) => setCaseOpen(item.key, open)}
            onChange={(next) => updateCase(item.key, next)}
            onRemove={() => removeCase(item.key)}
            onMoveUp={() => moveCase(index, -1)}
            onMoveDown={() => moveCase(index, 1)}
            onDuplicate={() => duplicateCase(index)}
          />
        ))}
      </div>
    </div>
  );
}
