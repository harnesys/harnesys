import type { GuardFinding } from '@harnesys/contracts';
import { ChevronDownIcon, ChevronRightIcon, ShieldCheckIcon } from 'lucide-react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatDateTime } from '@/shared/lib/format-clock';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import {
  ACTION_LABELS,
  ACTION_TONE,
  LABEL_TEXT,
  SEAM_LABELS,
} from '../model/guard-findings-labels';

export function FindingsTable({
  orgId,
  findings,
  expanded,
  onToggle,
  pending,
  onRelease,
  onRevoke,
}: {
  orgId: string;
  findings: readonly GuardFinding[];
  expanded: string | null;
  onToggle: (id: string) => void;
  pending: boolean;
  onRelease: (id: string) => void;
  onRevoke: (id: string) => void;
}) {
  const timeZone = useOrgTimeZone();
  return (
    <div className="overflow-hidden rounded-lg border" data-testid="content-guard-findings-table">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[52rem] text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="w-8 px-2 py-2" />
              <th className="w-36 px-3 py-2 font-medium">Time</th>
              <th className="w-32 px-3 py-2 font-medium">Seam</th>
              <th className="px-3 py-2 font-medium">Source</th>
              <th className="w-48 px-3 py-2 font-medium">Verdict</th>
              <th className="w-32 px-3 py-2 font-medium">Action</th>
              <th className="w-24 px-3 py-2 font-medium">Agent</th>
              <th className="w-28 px-3 py-2 font-medium" />
            </tr>
          </thead>
          <tbody>
            {findings.map((finding) => (
              <FindingRows
                key={finding.id}
                orgId={orgId}
                finding={finding}
                open={expanded === finding.id}
                timeZone={timeZone}
                pending={pending}
                onToggle={() => onToggle(finding.id)}
                onRelease={() => onRelease(finding.id)}
                onRevoke={() => onRevoke(finding.id)}
              />
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function FindingRows({
  orgId,
  finding,
  open,
  timeZone,
  pending,
  onToggle,
  onRelease,
  onRevoke,
}: {
  orgId: string;
  finding: GuardFinding;
  open: boolean;
  timeZone: string;
  pending: boolean;
  onToggle: () => void;
  onRelease: () => void;
  onRevoke: () => void;
}) {
  return (
    <>
      <tr
        className="border-b transition-colors hover:bg-muted/30"
        data-testid="content-guard-finding-row"
      >
        <td className="px-2 py-2 align-top">
          <button
            type="button"
            aria-label={open ? 'Hide details' : 'Show details'}
            className="cursor-pointer text-muted-foreground hover:text-foreground"
            onClick={onToggle}
          >
            {open ? (
              <ChevronDownIcon className="size-3.5" />
            ) : (
              <ChevronRightIcon className="size-3.5" />
            )}
          </button>
        </td>
        <td className="whitespace-nowrap px-3 py-2 align-top font-mono text-xs">
          {formatDateTime(finding.ts, timeZone)}
        </td>
        <td className="px-3 py-2 align-top text-xs">{SEAM_LABELS[finding.seam]}</td>
        <td className="px-3 py-2 align-top">
          <div className="flex flex-col leading-tight">
            <span className="font-mono text-xs">{finding.tool ?? finding.origin ?? '—'}</span>
            {finding.threadId === null ? null : (
              <a
                className="text-[11px] text-muted-foreground underline decoration-border underline-offset-2 hover:text-foreground"
                href={`/o/${orgId}/thread/${finding.threadId}`}
              >
                open thread
              </a>
            )}
          </div>
        </td>
        <td className="px-3 py-2 align-top">
          <div className="flex flex-col leading-tight">
            <span className="text-xs">
              {finding.label === null ? '—' : LABEL_TEXT[finding.label]}
            </span>
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {finding.score === null ? 'no score' : `${Math.round(finding.score * 100)}%`}
              {finding.line === null ? '' : ` · line ${finding.line}`}
            </span>
          </div>
        </td>
        <td className="px-3 py-2 align-top">
          <ActionCell finding={finding} />
        </td>
        <td className="px-3 py-2 align-top font-mono text-[11px] text-muted-foreground">
          {finding.agentId === null ? '—' : finding.agentId.slice(0, 8)}
        </td>
        <td className="py-2 pr-3 pl-3 text-right align-top">
          <ReleaseAction
            finding={finding}
            pending={pending}
            onRelease={onRelease}
            onRevoke={onRevoke}
          />
        </td>
      </tr>
      {open ? (
        <tr className="border-b bg-muted/20 last:border-b-0">
          <td colSpan={8} className="px-3 py-3">
            <FindingDetails finding={finding} />
          </td>
        </tr>
      ) : null}
    </>
  );
}

function ActionCell({ finding }: { finding: GuardFinding }) {
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant="outline" className={`font-normal ${ACTION_TONE[finding.action]}`}>
        {finding.released ? 'Released' : ACTION_LABELS[finding.action]}
      </Badge>
      {finding.dryRun && finding.plannedAction !== null ? (
        <span className="text-[11px] text-muted-foreground">
          dry run · would {finding.plannedAction}
        </span>
      ) : null}
    </div>
  );
}

function ReleaseAction({
  finding,
  pending,
  onRelease,
  onRevoke,
}: {
  finding: GuardFinding;
  pending: boolean;
  onRelease: () => void;
  onRevoke: () => void;
}) {
  if (finding.action !== 'quarantine') {
    return null;
  }
  if (finding.released) {
    return (
      <Button type="button" variant="ghost" size="xs" disabled={pending} onClick={onRevoke}>
        Re-quarantine
      </Button>
    );
  }
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={pending}
      data-testid="content-guard-finding-release"
      onClick={onRelease}
    >
      <ShieldCheckIcon className="size-3" /> Release
    </Button>
  );
}

function RuleHits({ finding }: { finding: GuardFinding }) {
  if (finding.hits.length === 0) {
    if (finding.signals.length === 0) {
      return <span className="text-muted-foreground">No heuristic signal matched this span</span>;
    }
    return (
      <div className="flex flex-wrap gap-1.5">
        {finding.signals.map((signal) => (
          <Badge key={signal} variant="secondary" className="font-mono font-normal">
            {signal}
          </Badge>
        ))}
      </div>
    );
  }
  return (
    <table className="w-full rounded-md border text-[11px]">
      <thead>
        <tr className="border-b bg-muted/40 text-left text-muted-foreground">
          <th className="w-40 px-2 py-1 font-medium">Rule</th>
          <th className="w-16 px-2 py-1 font-medium">Line</th>
          <th className="px-2 py-1 font-medium">Match</th>
        </tr>
      </thead>
      <tbody>
        {finding.hits.map((hit) => (
          <tr key={`${hit.id}-${hit.line}`} className="border-b last:border-b-0">
            <td className="px-2 py-1 font-mono">{hit.id}</td>
            <td className="px-2 py-1 tabular-nums">{hit.line}</td>
            <td className="px-2 py-1">
              <code className="break-all font-mono">{hit.match}</code>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function FindingDetails({ finding }: { finding: GuardFinding }) {
  return (
    <div className="flex flex-col gap-2 text-xs" data-testid="content-guard-finding-details">
      {finding.excerpt === null ? null : (
        <div>
          <p className="mb-1 text-muted-foreground">Excerpt (secrets redacted)</p>
          <pre className="max-h-40 overflow-auto whitespace-pre-wrap rounded-md border bg-background p-2 font-mono text-[11px]">
            {finding.excerpt}
          </pre>
        </div>
      )}
      <div>
        <p className="mb-1 text-muted-foreground">Rule hits</p>
        <RuleHits finding={finding} />
      </div>
      <p className="text-muted-foreground">
        {finding.skipped === null ? '' : `skipped: ${finding.skipped} · `}
        {finding.model === null
          ? ''
          : `model ${finding.model}${finding.modelId === null ? '' : ` (${finding.modelId.slice(0, 8)})`} · `}
        {finding.rubricHash === null ? '' : `rubric ${finding.rubricHash.slice(0, 8)} · `}
        finding {finding.id}
      </p>
    </div>
  );
}
