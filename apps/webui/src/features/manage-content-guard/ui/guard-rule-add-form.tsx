import { type GuardCustomRule, isValidGuardPattern } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export function AddRuleForm({
  existing,
  onAdd,
}: {
  existing: readonly string[];
  onAdd: (rule: GuardCustomRule) => void;
}) {
  const [id, setId] = useState('');
  const [label, setLabel] = useState('');
  const [pattern, setPattern] = useState('');
  const idValid = /^[a-z0-9][a-z0-9-]*$/.test(id) && id.length <= 64 && !existing.includes(id);
  const patternValid = pattern.length > 0 && pattern.length <= 300 && isValidGuardPattern(pattern);
  const ready = idValid && patternValid && label.trim().length > 0;

  const add = (): void => {
    if (!ready) {
      return;
    }
    onAdd({ id, label: label.trim(), pattern });
    setId('');
    setLabel('');
    setPattern('');
  };

  return (
    <div className="flex flex-col gap-2 rounded-md border border-dashed px-3 py-2">
      <p className="text-muted-foreground text-xs">
        Add a rule. The id appears on findings as a signal; the pattern is a case-insensitive
        regular expression.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <Input
          value={id}
          placeholder="id, e.g. supply-chain"
          className="h-8 w-52 font-mono text-xs"
          data-testid="content-guard-rule-id"
          onChange={(event) => setId(event.target.value)}
        />
        <Input
          value={label}
          placeholder="what it detects"
          className="h-8 w-64 text-xs"
          data-testid="content-guard-rule-label"
          onChange={(event) => setLabel(event.target.value)}
        />
        <Input
          value={pattern}
          placeholder="regex"
          className="h-8 min-w-64 flex-1 font-mono text-xs"
          data-testid="content-guard-rule-pattern"
          onChange={(event) => setPattern(event.target.value)}
        />
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={!ready}
          data-testid="content-guard-rule-add"
          onClick={add}
        >
          <PlusIcon className="size-3" /> Add rule
        </Button>
      </div>
      {id.length > 0 && !idValid ? (
        <p className="text-destructive text-xs">
          Use kebab-case a-z, 0-9 and dashes, and an id that is not taken.
        </p>
      ) : null}
      {pattern.length > 0 && !patternValid ? (
        <p className="text-destructive text-xs">This is not a valid regular expression.</p>
      ) : null}
    </div>
  );
}
