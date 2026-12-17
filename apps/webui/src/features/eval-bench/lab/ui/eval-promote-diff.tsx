import type { AgentPublic, EvalVariantView } from '@harnesys/contracts';
import { Badge } from '@/shared/ui/badge';
import { primaryModelText, variantModelText } from '../../model/eval-model';
import { EvalLineDiff } from './eval-line-diff';

interface FieldChange {
  label: string;
  before: string;
  after: string;
}

function snapshotToolList(variant: EvalVariantView): string[] {
  const raw = variant.snapshot.config.toolsJson;
  if (!Array.isArray(raw)) {
    return [];
  }
  return raw.filter((item): item is string => typeof item === 'string');
}

function formatFieldValue(value: unknown): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  if (Array.isArray(value)) {
    return value.length === 0 ? '—' : value.join(', ');
  }
  return String(value);
}

function existingFieldChanges(agent: AgentPublic, variant: EvalVariantView): FieldChange[] {
  const snapshot = variant.snapshot;
  const pairs: Array<{ label: string; before: unknown; after: unknown }> = [
    {
      label: 'Model',
      before: primaryModelText(agent.primaryModel),
      after: variantModelText(variant),
    },
    { label: 'Role', before: agent.role, after: snapshot.role },
    { label: 'Level', before: agent.level, after: snapshot.level },
    { label: 'Skills', before: agent.skills, after: snapshot.skills },
    { label: 'Tools', before: agent.tools ?? [], after: snapshotToolList(variant) },
    { label: 'Default mode', before: agent.defaultModeId, after: snapshot.defaultModeId },
    {
      label: 'Execution profile',
      before: agent.executionProfileId,
      after: snapshot.executionProfileId,
    },
    { label: 'Daily budget (limit)', before: agent.budgetUsdDaily, after: snapshot.budgetUsdDaily },
  ];
  const changes: FieldChange[] = [];
  for (const pair of pairs) {
    const before = formatFieldValue(pair.before);
    const after = formatFieldValue(pair.after);
    if (before !== after) {
      changes.push({ label: pair.label, before, after });
    }
  }
  return changes;
}

function fieldDiffSummary(changes: FieldChange[]): string {
  if (changes.length === 0) {
    return 'No scalar field changes from the selected agent.';
  }
  return `${changes.length} field${changes.length === 1 ? '' : 's'} differ from the selected agent.`;
}

export function EvalPromoteExistingPreview({
  agent,
  variant,
}: {
  agent: AgentPublic;
  variant: EvalVariantView;
}) {
  const changes = existingFieldChanges(agent, variant);
  const instructionsChanged = agent.instructions !== variant.snapshot.instructions;
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-muted/10 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">Diff vs {agent.name}</span>
        <Badge variant="outline">{fieldDiffSummary(changes)}</Badge>
      </div>
      {changes.length > 0 ? (
        <div className="flex flex-col gap-1 text-xs">
          {changes.map((change) => (
            <div
              key={change.label}
              className="grid gap-1 rounded-md bg-muted/20 px-2 py-1 md:grid-cols-[120px_1fr_1fr]"
            >
              <span className="font-medium">{change.label}</span>
              <span className="break-words text-muted-foreground">- {change.before}</span>
              <span className="break-words text-status-ok">+ {change.after}</span>
            </div>
          ))}
        </div>
      ) : null}
      {instructionsChanged ? (
        <div className="flex flex-col gap-1">
          <span className="font-medium text-xs">Instructions diff</span>
          <EvalLineDiff before={agent.instructions} after={variant.snapshot.instructions} />
        </div>
      ) : (
        <p className="text-muted-foreground text-xs">Instructions unchanged.</p>
      )}
    </div>
  );
}
