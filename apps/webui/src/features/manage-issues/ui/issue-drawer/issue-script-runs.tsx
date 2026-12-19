import type { BoardRule, IssueScriptRunPublic } from '@harnesys/contracts';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatFullDate } from '@/shared/lib/format-clock';
import { cn } from '@/shared/lib/utils';

function outcomeOf(run: IssueScriptRunPublic): string {
  if (run.status === 'running') {
    return 'running';
  }
  return run.outcome ?? run.status;
}

function outcomeClass(run: IssueScriptRunPublic): string {
  if (run.status === 'running') {
    return 'bg-muted text-muted-foreground';
  }
  if (run.outcome === 'completed') {
    return 'bg-status-ok/15 text-status-ok';
  }
  if (run.outcome === 'timeout') {
    return 'bg-status-warn/15 text-status-warn';
  }
  return 'bg-destructive/15 text-destructive';
}

function durationText(durationMs: number | null): string | null {
  if (durationMs === null) {
    return null;
  }
  if (durationMs < 1000) {
    return `${durationMs} ms`;
  }
  return `${(durationMs / 1000).toFixed(1)} s`;
}

function diagnosticsText(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function ScriptRunDetails({ run }: { run: IssueScriptRunPublic }) {
  const diagnostics = diagnosticsText(run.diagnostics);
  const sections = [
    diagnostics === null ? null : { label: 'Diagnostics', text: diagnostics },
    run.stdoutTail === null ? null : { label: 'Output', text: run.stdoutTail },
    run.stderrTail === null ? null : { label: 'stderr', text: run.stderrTail },
  ].filter((entry): entry is { label: string; text: string } => entry !== null);
  if (sections.length === 0) {
    return null;
  }
  return (
    <details className="mt-1">
      <summary className="cursor-pointer text-[10px] text-muted-foreground hover:text-foreground">
        Details
      </summary>
      <div className="mt-1 space-y-1.5">
        {sections.map((section) => (
          <div key={section.label}>
            <div className="font-medium text-[10px] text-muted-foreground">{section.label}</div>
            <pre className="mt-0.5 max-h-40 overflow-auto whitespace-pre-wrap break-words rounded bg-muted/60 p-1.5 font-mono text-[10px]">
              {section.text}
            </pre>
          </div>
        ))}
      </div>
    </details>
  );
}

function ruleOf(run: IssueScriptRunPublic, rules: BoardRule[]): BoardRule | undefined {
  const ruleId = run.matchedRuleId ?? run.ruleId;
  return ruleId ? rules.find((item) => item.id === ruleId) : undefined;
}

export function IssueScriptRuns({
  runs,
  rules,
}: {
  runs: IssueScriptRunPublic[];
  rules: BoardRule[];
}) {
  const timeZone = useOrgTimeZone();
  return (
    <ul className="space-y-2.5">
      {runs.map((run) => {
        const duration = durationText(run.durationMs);
        const rule = ruleOf(run, rules);
        const meta = [
          run.phase === 'effect' ? 'effect' : 'gate',
          duration,
          run.exitCode === null ? null : `exit ${run.exitCode}`,
          rule ? `rule ${rule.name ?? rule.id.slice(0, 8)}` : null,
          formatFullDate(run.createdAt, timeZone),
        ].filter((part): part is string => part !== null);
        return (
          <li key={run.id} className="flex flex-col gap-1">
            <span className="flex flex-wrap items-center gap-1.5">
              <span className="font-medium text-foreground">{run.step}</span>
              <span
                className={cn(
                  'inline-flex items-center rounded px-1 font-mono text-[10px] uppercase',
                  outcomeClass(run),
                )}
              >
                {outcomeOf(run)}
              </span>
              {run.verdict ? (
                <span className="rounded bg-muted px-1 font-mono text-[10px]">{run.verdict}</span>
              ) : null}
            </span>
            <span className="text-[10px] text-muted-foreground/70">{meta.join(' · ')}</span>
            {run.summary ? (
              <span className="break-words text-[10px] text-muted-foreground" title={run.summary}>
                {run.summary}
              </span>
            ) : null}
            <ScriptRunDetails run={run} />
          </li>
        );
      })}
    </ul>
  );
}
