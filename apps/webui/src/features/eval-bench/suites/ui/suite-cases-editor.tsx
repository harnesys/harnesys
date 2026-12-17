import { EVAL_MAX_CASES_PER_SUITE } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { newEditableCase } from '../model/suite-draft-factories';
import type { EditableCase } from '../model/suite-draft-types';
import { SuiteCaseEditor } from './suite-case-editor';

export function SuiteCasesEditor({
  cases,
  onChange,
}: {
  cases: EditableCase[];
  onChange: (next: EditableCase[]) => void;
}) {
  const existingIds = cases.map((item) => item.id);

  const updateCase = (key: string, next: EditableCase) => {
    onChange(cases.map((item) => (item.key === key ? next : item)));
  };

  const removeCase = (key: string) => {
    if (cases.length <= 1) {
      return;
    }
    onChange(cases.filter((item) => item.key !== key));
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
    onChange([...cases, newEditableCase(cases.length + 1, existingIds)]);
  };

  return (
    <Card data-testid="suite-cases-editor">
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <CardTitle>
            Cases ({cases.length}/{EVAL_MAX_CASES_PER_SUITE})
          </CardTitle>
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
        <p className="text-muted-foreground text-sm">
          Each case has a prompt, optional fixture workspace or folder ref, limits, tags, and
          declarative criteria. Reorder cases to control execution order.
        </p>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {cases.map((item, index) => (
          <SuiteCaseEditor
            key={item.key}
            caseDraft={item}
            index={index}
            total={cases.length}
            onChange={(next) => updateCase(item.key, next)}
            onRemove={() => removeCase(item.key)}
            onMoveUp={() => moveCase(index, -1)}
            onMoveDown={() => moveCase(index, 1)}
          />
        ))}
      </CardContent>
    </Card>
  );
}
