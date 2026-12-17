import { useId } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export interface ScorecardFilterValues {
  agentId: string;
  suiteKey: string;
  variantHash: string;
}

export function EvalScorecardFilters({
  agents,
  values,
  onChange,
  onClear,
}: {
  agents: Array<{ id: string; name: string }>;
  values: ScorecardFilterValues;
  onChange: (next: ScorecardFilterValues) => void;
  onClear: () => void;
}) {
  const agentId = useId();
  const suiteKeyId = useId();
  const variantHashId = useId();
  const hasFilters = Boolean(
    values.agentId.trim() || values.suiteKey.trim() || values.variantHash.trim(),
  );
  return (
    <div
      className="flex flex-col gap-3 rounded-xl border bg-muted/10 p-3"
      data-testid="eval-scorecard-filters"
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <label htmlFor={agentId} className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Agent</span>
          <select
            id={agentId}
            className="h-7 rounded-lg border border-input bg-transparent px-2 text-sm"
            value={values.agentId}
            onChange={(event) => onChange({ ...values, agentId: event.target.value })}
          >
            <option value="">All agents</option>
            {agents.map((agent) => (
              <option key={agent.id} value={agent.id}>
                {agent.name}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={suiteKeyId} className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Suite key</span>
          <Input
            id={suiteKeyId}
            value={values.suiteKey}
            placeholder="e.g. code-fix"
            onChange={(event) => onChange({ ...values, suiteKey: event.target.value })}
          />
        </label>
        <label htmlFor={variantHashId} className="flex flex-col gap-1 text-xs">
          <span className="font-medium text-muted-foreground">Variant hash</span>
          <Input
            id={variantHashId}
            value={values.variantHash}
            placeholder="v1:…"
            className="font-mono text-xs"
            onChange={(event) => onChange({ ...values, variantHash: event.target.value })}
          />
        </label>
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground text-xs">
          Filters are applied on the server when listing scorecards.
        </p>
        <Button type="button" variant="ghost" size="xs" disabled={!hasFilters} onClick={onClear}>
          Clear filters
        </Button>
      </div>
    </div>
  );
}
