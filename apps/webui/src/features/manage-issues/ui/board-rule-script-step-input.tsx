import { useEffect, useState } from 'react';
import { cn } from '@/shared/lib/utils';
import { Input } from '@/shared/ui/input';
import { isValidScriptStep, normalizeScriptStep } from '../model/rule-scripts';

export function ScriptStepInput({
  step,
  onCommit,
  className,
  label = 'Script step',
}: {
  step: string;
  onCommit: (step: string) => void;
  className?: string;
  label?: string;
}) {
  const [draft, setDraft] = useState(step);
  useEffect(() => {
    setDraft(step);
  }, [step]);
  const normalized = normalizeScriptStep(draft);
  const valid = isValidScriptStep(normalized);
  const commit = () => {
    if (!valid) {
      return;
    }
    if (normalized !== draft) {
      setDraft(normalized);
    }
    if (normalized !== step) {
      onCommit(normalized);
    }
  };
  return (
    <Input
      value={draft}
      placeholder="check"
      aria-label={label}
      aria-invalid={!valid}
      title="Lowercase slug: letters, digits, _ and - (1-49 characters)"
      className={cn('h-7 font-mono text-xs', !valid && 'border-destructive/50', className)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') {
          event.preventDefault();
          event.currentTarget.blur();
        }
      }}
    />
  );
}
