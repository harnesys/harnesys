import { Badge } from '@/shared/ui/badge';
import type { VariantPatchDraft } from '../model/lab-patch';
import {
  diffVariantDrafts,
  type VariantDraftChange,
  type VariantDraftChangeKind,
} from '../model/lab-variant-diff';
import { diffLines } from '../model/line-diff';

function changeBadgeClass(kind: VariantDraftChangeKind): string {
  if (kind === 'instructions') {
    return 'border-live/30 bg-live/10 text-live';
  }
  if (kind === 'json') {
    return 'border-status-warn/30 bg-status-warn/10 text-status-warn';
  }
  return 'border-status-ok/30 bg-status-ok/10 text-status-ok';
}

export function EvalLabChangeBadges({
  changes,
  emptyText,
}: {
  changes: VariantDraftChange[];
  emptyText?: string;
}) {
  if (changes.length === 0) {
    return emptyText ? <span className="text-muted-foreground text-xs">{emptyText}</span> : null;
  }
  return (
    <span className="flex flex-wrap items-center gap-1">
      {changes.map((change) => (
        <Badge
          key={change.field}
          variant="outline"
          className={changeBadgeClass(change.kind)}
          title={`Changed: ${change.label}`}
        >
          {change.label}
        </Badge>
      ))}
    </span>
  );
}

function InstructionDiff({ before, after }: { before: string; after: string }) {
  const rows = diffLines(before, after);
  return (
    <div className="max-h-56 overflow-auto rounded-lg border bg-muted/20 font-mono text-xs leading-relaxed">
      {rows.map((row, index) => {
        let rowClass = 'px-2 text-muted-foreground';
        let prefix = ' ';
        if (row.kind === 'added') {
          rowClass = 'bg-status-ok/10 px-2 text-status-ok';
          prefix = '+';
        } else if (row.kind === 'removed') {
          rowClass = 'bg-destructive/10 px-2 text-destructive';
          prefix = '-';
        }
        return (
          <div key={`${row.kind}-${index}`} className={rowClass}>
            <span className="inline-block w-4 shrink-0 select-none">{prefix}</span>
            <span className="whitespace-pre-wrap break-words">{row.text || ' '}</span>
          </div>
        );
      })}
    </div>
  );
}

function FieldValue({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone: 'before' | 'after';
}) {
  const toneClass =
    tone === 'before'
      ? 'border-destructive/20 bg-destructive/5 text-destructive/90'
      : 'border-status-ok/20 bg-status-ok/5 text-status-ok';
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <span className="font-medium text-[10px] text-muted-foreground">{label}</span>
      <pre
        className={`max-h-40 overflow-auto whitespace-pre-wrap break-words rounded-lg border p-2 font-mono text-xs ${toneClass}`}
      >
        {value.trim().length > 0 ? value : '∅'}
      </pre>
    </div>
  );
}

function ChangeCard({ change }: { change: VariantDraftChange }) {
  const showLineDiff =
    change.kind === 'instructions' && change.before.length > 0 && change.after.length > 0;
  let body = (
    <div className="grid gap-2 md:grid-cols-2">
      <FieldValue label="Before" value={change.before} tone="before" />
      <FieldValue label="After" value={change.after} tone="after" />
    </div>
  );
  if (showLineDiff) {
    body = <InstructionDiff before={change.before} after={change.after} />;
  }
  return (
    <section className="flex flex-col gap-2 rounded-lg border bg-card/60 p-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-xs">{change.label}</span>
        <Badge variant="outline" className={changeBadgeClass(change.kind)}>
          changed
        </Badge>
      </div>
      {body}
    </section>
  );
}

function ChangeList({ changes }: { changes: VariantDraftChange[] }) {
  if (changes.length === 0) {
    return <p className="text-muted-foreground text-xs">Identical to this reference.</p>;
  }
  return (
    <div className="flex flex-col gap-2">
      {changes.map((change) => (
        <ChangeCard key={change.field} change={change} />
      ))}
    </div>
  );
}

export function EvalLabDraftDiff({
  base,
  draft,
  baseLabel,
  previous,
  defaultOpen,
}: {
  base: VariantPatchDraft;
  draft: VariantPatchDraft;
  baseLabel: string;
  previous?: { label: string; draft: VariantPatchDraft };
  defaultOpen?: boolean;
}) {
  const baseChanges = diffVariantDrafts(base, draft);
  const previousChanges = previous ? diffVariantDrafts(previous.draft, draft) : [];
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-[11px] text-muted-foreground">vs {baseLabel}</span>
        <EvalLabChangeBadges changes={baseChanges} emptyText="No changes" />
      </div>
      {previous ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-medium text-[11px] text-muted-foreground">vs {previous.label}</span>
          <EvalLabChangeBadges changes={previousChanges} emptyText="No changes" />
        </div>
      ) : null}
      <details
        className="rounded-lg border border-border/60 px-2.5 py-2"
        open={defaultOpen && baseChanges.length > 0}
      >
        <summary className="cursor-pointer font-medium text-xs">Highlighted diff</summary>
        <div className="mt-2 flex flex-col gap-3">
          <div className="flex flex-col gap-2">
            <span className="font-medium text-[11px] text-muted-foreground">vs {baseLabel}</span>
            <ChangeList changes={baseChanges} />
          </div>
          {previous ? (
            <div className="flex flex-col gap-2">
              <span className="font-medium text-[11px] text-muted-foreground">
                vs {previous.label}
              </span>
              <ChangeList changes={previousChanges} />
            </div>
          ) : null}
        </div>
      </details>
    </div>
  );
}
