import type { EvalCriterion, EvalSuiteDefinition } from '@harnesys/contracts';
import { AlertTriangleIcon } from 'lucide-react';
import { Badge } from '@/shared/ui/badge';

export function suiteHasCommandCriteria(definition: EvalSuiteDefinition): boolean {
  return definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'command'),
  );
}

export function suiteHasJudgeCriteria(definition: EvalSuiteDefinition): boolean {
  return definition.cases.some((item) =>
    item.criteria.some((criterion) => criterion.kind === 'judge'),
  );
}

function limitsSummary(criterion: Extract<EvalCriterion, { kind: 'limits' }>): string {
  const parts: string[] = [];
  if (criterion.maxSteps !== undefined) {
    parts.push(`max ${criterion.maxSteps} steps`);
  }
  if (criterion.maxToolErrors !== undefined) {
    parts.push(`max ${criterion.maxToolErrors} tool errors`);
  }
  if (criterion.maxWallTimeMs !== undefined) {
    parts.push(`max ${criterion.maxWallTimeMs}ms`);
  }
  if (criterion.maxInputTokens !== undefined) {
    parts.push(`max ${criterion.maxInputTokens} input tokens`);
  }
  if (criterion.maxOutputTokens !== undefined) {
    parts.push(`max ${criterion.maxOutputTokens} output tokens`);
  }
  if (criterion.maxCostUsd !== undefined) {
    parts.push(`max $${criterion.maxCostUsd}`);
  }
  return `limits: ${parts.join(', ') || 'none set'}`;
}

function judgeSummary(criterion: Extract<EvalCriterion, { kind: 'judge' }>): string {
  const text = criterion.rubric.slice(0, 80);
  return `judge rubric: ${text}${criterion.rubric.length > 80 ? '…' : ''}`;
}

export function criterionSummary(criterion: EvalCriterion): string {
  switch (criterion.kind) {
    case 'text_non_empty':
      return 'non-empty final text';
    case 'text_contains':
      return `contains "${criterion.value}"`;
    case 'text_not_contains':
      return `not contains "${criterion.value}"`;
    case 'text_equals':
      return `equals "${criterion.value}"`;
    case 'final_json':
      return 'final text is JSON matching schema';
    case 'file_exists':
      return `file exists ${criterion.path}`;
    case 'file_contains':
      return `${criterion.path} contains "${criterion.value}"`;
    case 'file_sha256':
      return `${criterion.path} sha256 matches`;
    case 'file_changed':
      return criterion.path ? `${criterion.path} changed` : 'any file changed';
    case 'command':
      return `command: ${criterion.argv.join(' ')}`;
    case 'limits':
      return limitsSummary(criterion);
    case 'judge':
      return judgeSummary(criterion);
    default:
      return 'criterion';
  }
}

function RequirementGroup({ label, values }: { label: string; values?: readonly string[] }) {
  if (!values || values.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        {label}
      </span>
      {values.map((value) => (
        <Badge key={value} variant="outline">
          {value}
        </Badge>
      ))}
    </div>
  );
}

export function EvalLabSuitePreview({
  definition,
  sourceLabel,
}: {
  definition: EvalSuiteDefinition;
  sourceLabel: string;
}) {
  const hasCommands = suiteHasCommandCriteria(definition);
  const hasJudge = suiteHasJudgeCriteria(definition);
  const requirements = definition.requirements;
  return (
    <div
      className="flex flex-col gap-3 rounded-lg border bg-muted/10 p-3"
      data-testid="lab-suite-preview"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-sm">{definition.name}</span>
        <Badge variant="outline" className="text-muted-foreground">
          {sourceLabel}
        </Badge>
        <Badge variant="outline">{definition.cases.length} cases</Badge>
        <Badge variant="outline">default {definition.defaultRepeats} repeats</Badge>
        <Badge variant="outline">
          {definition.scoring.passRule === 'all_required'
            ? 'all required criteria'
            : `weighted threshold ${definition.scoring.passThreshold ?? '—'}`}
        </Badge>
        {hasCommands ? (
          <Badge
            variant="outline"
            className="border-status-warn/30 bg-status-warn/10 text-status-warn"
          >
            command criteria
          </Badge>
        ) : null}
        {hasJudge ? (
          <Badge variant="outline" className="border-live/30 bg-live/10 text-live">
            judge criteria
          </Badge>
        ) : null}
      </div>
      {definition.description ? (
        <p className="text-muted-foreground text-sm">{definition.description}</p>
      ) : null}
      {definition.tags.length > 0 ? (
        <RequirementGroup label="Tags" values={definition.tags} />
      ) : null}
      <div className="flex flex-wrap gap-x-4 gap-y-1.5">
        <RequirementGroup label="Tools" values={requirements.tools} />
        <RequirementGroup label="Skills" values={requirements.skills} />
        <RequirementGroup label="Runners" values={requirements.runnerIds} />
        {requirements.workspace ? (
          <Badge variant="outline" className="self-center">
            workspace fixture
          </Badge>
        ) : null}
      </div>
      {hasCommands ? (
        <div className="flex items-start gap-2 rounded-lg border border-status-warn/30 bg-status-warn/10 p-2.5 text-status-warn text-xs">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            This suite includes command criteria. They run argv directly (no shell) in a fresh copy
            of the trial workspace and must be trusted.
          </span>
        </div>
      ) : null}
      <details className="rounded-lg border border-border/60 px-3 py-2">
        <summary className="cursor-pointer font-medium text-sm">
          Preview cases ({definition.cases.length})
        </summary>
        <div className="mt-2 flex max-h-80 flex-col gap-2 overflow-y-auto pr-1">
          {definition.cases.map((item) => (
            <section
              key={item.id}
              className="flex flex-col gap-1.5 rounded-lg border bg-card/60 p-2.5"
            >
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium text-sm">{item.title}</span>
                <span className="font-mono text-muted-foreground text-xs">{item.id}</span>
                <Badge variant="outline" className="text-muted-foreground">
                  {item.workspace.kind === 'fixture'
                    ? `${item.workspace.files.length} fixture files`
                    : item.workspace.kind}
                </Badge>
              </div>
              <p className="line-clamp-3 whitespace-pre-wrap text-muted-foreground text-xs">
                {item.prompt}
              </p>
              <div className="flex flex-wrap gap-1">
                {item.criteria.length === 0 ? (
                  <span className="text-muted-foreground text-xs">No criteria</span>
                ) : (
                  item.criteria.map((criterion) => (
                    <Badge
                      key={criterion.id}
                      variant="outline"
                      title={criterionSummary(criterion)}
                      className={
                        criterion.kind === 'command'
                          ? 'border-status-warn/30 text-status-warn'
                          : 'text-muted-foreground'
                      }
                    >
                      {criterion.id}: {criterionSummary(criterion)}
                    </Badge>
                  ))
                )}
              </div>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
