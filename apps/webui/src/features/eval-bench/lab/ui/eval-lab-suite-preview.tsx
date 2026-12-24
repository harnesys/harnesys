import {
  type EvalCase,
  type EvalCriterion,
  type EvalSuiteDefinition,
  resolveEvalCaseTurns,
} from '@harnesys/contracts';
import {
  AlertTriangleIcon,
  BotIcon,
  CheckIcon,
  ChevronRightIcon,
  FolderIcon,
  LayersIcon,
  Repeat2Icon,
  TagIcon,
  TargetIcon,
  TerminalIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/shared/lib/utils';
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
    parts.push(`${criterion.maxWallTimeMs}ms`);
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

function memorySelectorSummary(criterion: {
  key?: string;
  textContains?: string;
  scope?: string;
}): string {
  const parts: string[] = [];
  if (criterion.scope) {
    parts.push(criterion.scope);
  }
  if (criterion.key) {
    parts.push(`key ${criterion.key}`);
  }
  if (criterion.textContains) {
    const text = criterion.textContains;
    parts.push(`text "${text.slice(0, 60)}${text.length > 60 ? '…' : ''}"`);
  }
  return parts.join(' · ') || 'any memory';
}

function afterTurnSummary(afterTurn: number | undefined): string {
  return afterTurn === undefined ? '' : ` after turn ${afterTurn}`;
}

export function criterionSummary(criterion: EvalCriterion): string {
  switch (criterion.kind) {
    case 'text_non_empty':
      return 'reply is not empty';
    case 'text_contains':
      return `contains "${criterion.value}"`;
    case 'text_not_contains':
      return `does not contain "${criterion.value}"`;
    case 'text_equals':
      return `equals "${criterion.value}"`;
    case 'final_json':
      return 'valid JSON schema';
    case 'file_exists':
      return `file exists: ${criterion.path}`;
    case 'file_contains':
      return `${criterion.path} contains "${criterion.value}"`;
    case 'file_sha256':
      return `${criterion.path} matches SHA-256`;
    case 'file_changed':
      return criterion.path ? `${criterion.path} changed` : 'any file changed';
    case 'command':
      return `command: ${criterion.argv.join(' ')}`;
    case 'limits':
      return limitsSummary(criterion);
    case 'judge':
      return `judge: ${criterion.rubric.slice(0, 80)}${criterion.rubric.length > 80 ? '…' : ''}`;
    case 'memory_has':
      return `memory has ${memorySelectorSummary(criterion)}${criterion.atLeast === undefined ? '' : ` (at least ${criterion.atLeast})`}${afterTurnSummary(criterion.afterTurn)}`;
    case 'memory_absent':
      return `memory lacks ${memorySelectorSummary(criterion)}${afterTurnSummary(criterion.afterTurn)}`;
    case 'memory_count':
      return `memory count ${criterion.scope ? `${criterion.scope} ` : ''}${criterion.key ? `key ${criterion.key} ` : ''}${criterion.op} ${criterion.value}${afterTurnSummary(criterion.afterTurn)}`;
    default:
      return 'criterion';
  }
}

function criterionTone(criterion: EvalCriterion) {
  if (criterion.kind === 'command') {
    return {
      chip: 'bg-status-warn/10 text-status-warn',
      icon: TerminalIcon,
      iconClass: 'text-status-warn',
    };
  }
  if (criterion.kind === 'judge') {
    return {
      chip: 'bg-live/10 text-live',
      icon: BotIcon,
      iconClass: 'text-live',
    };
  }
  return {
    chip: 'bg-muted/50 text-foreground/75',
    icon: CheckIcon,
    iconClass: 'text-status-ok',
  };
}

function StatTile({
  icon: Icon,
  iconClass = 'text-muted-foreground',
  iconBg = 'bg-muted/60',
  label,
  value,
  compact = false,
}: {
  icon: typeof LayersIcon;
  iconClass?: string;
  iconBg?: string;
  label: string;
  value: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className="flex min-w-0 items-start gap-2.5 rounded-lg border border-border/60 bg-muted/10 px-3 py-2.5">
      <span
        className={cn('mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-md', iconBg)}
      >
        <Icon className={cn('size-3.5', iconClass)} />
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          {label}
        </span>
        <span
          className={cn(
            'font-heading font-semibold leading-tight',
            compact ? 'text-sm' : 'text-lg tabular-nums',
          )}
        >
          {value}
        </span>
      </div>
    </div>
  );
}

function RequirementGroup({
  label,
  values,
  icon: Icon,
  asTags = false,
}: {
  label: string;
  values?: readonly string[];
  icon?: typeof TagIcon;
  asTags?: boolean;
}) {
  if (!values || values.length === 0) {
    return null;
  }
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="inline-flex items-center gap-1 font-medium text-[10px] text-muted-foreground uppercase tracking-wider">
        {Icon ? <Icon className="size-3 shrink-0" /> : null}
        {label}
      </span>
      {values.map((value, index) =>
        asTags ? (
          <Badge
            key={`${value}-${index}`}
            variant="outline"
            className="h-4 px-1.5 font-normal text-[10px] text-muted-foreground"
          >
            #{value}
          </Badge>
        ) : (
          <span
            key={`${value}-${index}`}
            className="rounded-md bg-muted/50 px-1.5 py-0.5 text-foreground/75 text-xs"
          >
            {value}
          </span>
        ),
      )}
    </div>
  );
}

function workspaceLabel(item: EvalCase): string {
  if (item.workspace.kind === 'fixture') {
    return `${item.workspace.files.length} fixture ${item.workspace.files.length === 1 ? 'file' : 'files'}`;
  }
  if (item.workspace.kind === 'workspaceRef') {
    return `folder · ${item.workspace.ref.kind === 'folder' ? item.workspace.ref.path : item.workspace.ref.kind}`;
  }
  return 'no workspace';
}

export function EvalLabSuitePreview({
  definition,
  sourceLabel,
  hideHeader = false,
}: {
  definition: EvalSuiteDefinition;
  sourceLabel?: string;
  hideHeader?: boolean;
}) {
  const hasCommands = suiteHasCommandCriteria(definition);
  const hasJudge = suiteHasJudgeCriteria(definition);
  const requirements = definition.requirements;
  const criteriaCount = definition.cases.reduce((sum, item) => sum + item.criteria.length, 0);
  const hasRequirements = Boolean(
    requirements.tools?.length ||
      requirements.skills?.length ||
      requirements.runnerIds?.length ||
      requirements.workspace,
  );
  return (
    <div className="flex flex-col gap-5" data-testid="lab-suite-preview">
      {!hideHeader ? (
        <div className="flex flex-col gap-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium text-foreground text-sm">{definition.name}</span>
            {sourceLabel ? (
              <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] text-muted-foreground">
                {sourceLabel}
              </span>
            ) : null}
          </div>
          {definition.description ? (
            <p className="max-w-2xl text-foreground/75 text-sm leading-relaxed">
              {definition.description}
            </p>
          ) : null}
        </div>
      ) : null}

      <div className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <StatTile
            icon={LayersIcon}
            iconBg="bg-status-info/10"
            iconClass="text-status-info"
            label={definition.cases.length === 1 ? 'Case' : 'Cases'}
            value={definition.cases.length}
          />
          <StatTile
            icon={CheckIcon}
            iconBg="bg-status-ok/10"
            iconClass="text-status-ok"
            label="Checks"
            value={criteriaCount}
          />
          <StatTile
            icon={Repeat2Icon}
            iconBg="bg-live/10"
            iconClass="text-live"
            label={definition.defaultRepeats === 1 ? 'Repeat' : 'Repeats'}
            value={definition.defaultRepeats}
          />
          <StatTile
            icon={TargetIcon}
            iconBg="bg-status-violet/10"
            iconClass="text-status-violet"
            label="Pass rule"
            compact
            value={
              definition.scoring.passRule === 'all_required'
                ? 'All required checks'
                : `Weighted score ≥ ${definition.scoring.passThreshold ?? '—'}`
            }
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          {hasCommands ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-status-warn/30 bg-status-warn/10 px-2 py-0.5 font-medium text-[11px] text-status-warn">
              <AlertTriangleIcon className="size-3" />
              command checks
            </span>
          ) : null}
          {hasJudge ? (
            <span className="rounded-full border border-live/30 bg-live/10 px-2 py-0.5 font-medium text-[11px] text-live">
              judge checks
            </span>
          ) : null}
          {definition.tags.length > 0 ? (
            <RequirementGroup asTags icon={TagIcon} label="Tags" values={definition.tags} />
          ) : null}
          {definition.memory ? (
            <Badge variant="outline" className="text-muted-foreground">
              memory: {definition.memory}
            </Badge>
          ) : null}
        </div>
        {hasRequirements ? (
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">
            <RequirementGroup label="Tools" values={requirements.tools} />
            <RequirementGroup label="Skills" values={requirements.skills} />
            <RequirementGroup label="Runners" values={requirements.runnerIds} />
            {requirements.workspace ? (
              <Badge variant="outline" className="text-muted-foreground">
                <FolderIcon className="size-3" />
                workspace fixture
              </Badge>
            ) : null}
          </div>
        ) : null}
      </div>

      {hasCommands ? (
        <div className="flex items-start gap-2 rounded-lg bg-status-warn/10 p-2.5 text-status-warn text-xs">
          <AlertTriangleIcon className="mt-0.5 size-4 shrink-0" />
          <span>
            Runs command checks against a fresh copy of the case workspace. Only run suites you
            trust, and review the commands before launching.
          </span>
        </div>
      ) : null}

      <details className="group border-border/50 border-t pt-4" open>
        <summary className="flex cursor-pointer list-none items-center gap-2 rounded-md text-sm outline-none marker:hidden focus-visible:ring-2 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden">
          <ChevronRightIcon className="size-3.5 text-muted-foreground transition-transform group-open:rotate-90" />
          <span className="font-semibold">Cases</span>
          <Badge variant="outline" className="font-normal text-muted-foreground">
            {definition.cases.length}
          </Badge>
        </summary>
        <div className="mt-4 flex max-h-80 flex-col divide-y divide-border/40 overflow-y-auto pr-1">
          {definition.cases.map((item, index) => (
            <section key={item.id} className="flex gap-3 py-4 first:pt-0 last:pb-0">
              <span className="w-5 shrink-0 pt-0.5 font-mono text-muted-foreground/70 text-xs tabular-nums">
                {String(index + 1).padStart(2, '0')}
              </span>
              <div className="flex min-w-0 flex-1 flex-col gap-2">
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                  <span className="font-medium text-foreground text-sm">{item.title}</span>
                  <span className="font-mono text-[11px] text-muted-foreground/70">{item.id}</span>
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground/70">
                    {item.workspace.kind !== 'none' ? (
                      <FolderIcon className="size-3 shrink-0" />
                    ) : null}
                    {workspaceLabel(item)}
                  </span>
                  {item.memory ? (
                    <span className="text-[11px] text-muted-foreground/70">
                      memory: {item.memory}
                    </span>
                  ) : null}
                </div>
                {item.turns !== undefined ? (
                  <ol className="flex flex-col gap-1">
                    {resolveEvalCaseTurns(item).map((turn, turnIndex) => (
                      <li
                        key={`${turnIndex}-${turn.text.slice(0, 16)}`}
                        className="flex gap-2 text-xs leading-relaxed"
                      >
                        <span className="shrink-0 font-mono text-[10px] text-muted-foreground/70 uppercase">
                          turn {turnIndex + 1} · {turn.role}
                        </span>
                        <span className="line-clamp-3 whitespace-pre-wrap text-foreground/75">
                          {turn.text}
                        </span>
                      </li>
                    ))}
                  </ol>
                ) : (
                  <p className="line-clamp-3 whitespace-pre-wrap text-foreground/75 text-xs leading-relaxed">
                    {resolveEvalCaseTurns(item)[0]?.text ?? ''}
                  </p>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {item.criteria.length === 0 ? (
                    <span className="text-muted-foreground text-xs">No checks</span>
                  ) : (
                    item.criteria.map((criterion) => {
                      const tone = criterionTone(criterion);
                      const Icon = tone.icon;
                      return (
                        <span
                          key={criterion.id}
                          title={criterionSummary(criterion)}
                          className={cn(
                            'inline-flex max-w-full items-start gap-1 rounded-md px-1.5 py-0.5 text-[11px] leading-snug',
                            tone.chip,
                          )}
                        >
                          <Icon className={cn('mt-0.5 size-3 shrink-0', tone.iconClass)} />
                          <span className="break-words">
                            <span className="font-medium">{criterion.id}</span>
                            <span className="mx-1 opacity-50">·</span>
                            {criterionSummary(criterion)}
                          </span>
                        </span>
                      );
                    })
                  )}
                </div>
              </div>
            </section>
          ))}
        </div>
      </details>
    </div>
  );
}
