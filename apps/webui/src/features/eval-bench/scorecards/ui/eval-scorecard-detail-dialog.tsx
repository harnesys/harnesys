import type { EvalScorecard } from '@harnesys/contracts';
import { DownloadIcon, ExternalLinkIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { relativeTimeText } from '@/shared/lib/relative-time';
import { Badge } from '@/shared/ui/badge';
import { Button, buttonVariants } from '@/shared/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import {
  downloadScorecardJson,
  formatScorecardPercent,
  scorecardSuiteLabel,
  shortHash,
} from '../model/scorecard-format';
import { scorecardViewData } from '../model/scorecard-view';
import { ScorecardMetricsGrid } from './eval-scorecard-metrics';

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 text-xs">
      <dt className="text-[10px] text-muted-foreground uppercase tracking-wide">{label}</dt>
      <dd className="break-words">{children}</dd>
    </div>
  );
}

function ScorecardDetailBody({
  scorecard,
  agentLabel,
}: {
  scorecard: EvalScorecard;
  agentLabel: string;
}) {
  const data = scorecardViewData(scorecard);
  const { aggregate } = data;
  const hasPayload = scorecard.scorecard !== null;
  return (
    <div className="flex max-h-[70dvh] flex-col gap-3 overflow-y-auto pr-1">
      <dl className="grid gap-2 sm:grid-cols-2">
        <DetailRow label="Suite">
          {scorecardSuiteLabel(scorecard)}
          {data.suiteName ? ` · ${data.suiteName}` : ''}
        </DetailRow>
        <DetailRow label="Published">
          {relativeTimeText(scorecard.publishedAt)} · {scorecard.publishedAt}
        </DetailRow>
        {data.experimentTitle ? (
          <DetailRow label="Experiment">{data.experimentTitle}</DetailRow>
        ) : null}
        <DetailRow label="Suite hash">
          <code className="font-mono text-[11px]" title={scorecard.suiteHash}>
            {scorecard.suiteHash}
          </code>
        </DetailRow>
        <DetailRow label="Variant hash">
          <code className="font-mono text-[11px]" title={scorecard.variantHash}>
            {scorecard.variantHash}
          </code>
        </DetailRow>
        <DetailRow label="Agent">{agentLabel}</DetailRow>
        <DetailRow label="Variant / label">
          {data.variantName ?? scorecard.label}
          {data.variantName && data.variantName !== scorecard.label ? ` · ${scorecard.label}` : ''}
        </DetailRow>
        <DetailRow label="Published by">{scorecard.publishedByUserId}</DetailRow>
        <DetailRow label="Scorecard id">
          <code className="font-mono text-[11px]">{scorecard.id}</code>
        </DetailRow>
      </dl>

      {hasPayload ? (
        <>
          <ScorecardMetricsGrid data={data} />
          <dl className="grid gap-2 text-xs sm:grid-cols-3">
            <DetailRow label="Trials">
              {aggregate.trialCount === null ? '—' : aggregate.trialCount}
            </DetailRow>
            <DetailRow label="Stability">
              {aggregate.stabilityFraction === null
                ? '—'
                : `${formatScorecardPercent(aggregate.stabilityFraction)} (${aggregate.consistentCases ?? 0}/${aggregate.casesWithRepeats ?? 0} cases)`}
            </DetailRow>
            <DetailRow label="Flaky cases">
              {aggregate.flakyCaseCount > 0 ? aggregate.flakyCaseCount : 'None recorded'}
            </DetailRow>
            <DetailRow label="Artifact stability">
              {aggregate.manifestStability === null
                ? '—'
                : formatScorecardPercent(aggregate.manifestStability)}
            </DetailRow>
            <DetailRow label="Final text stability">
              {aggregate.finalTextStability === null
                ? '—'
                : formatScorecardPercent(aggregate.finalTextStability)}
            </DetailRow>
            <DetailRow label="Report reference">{data.reportRef ?? 'Not embedded'}</DetailRow>
          </dl>

          {data.cases.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="font-medium text-xs">Per-case outcomes</h3>
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-left text-xs">
                  <thead className="bg-muted/30 text-muted-foreground">
                    <tr>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Case
                      </th>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Passed
                      </th>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Failed
                      </th>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Run failed
                      </th>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Pending
                      </th>
                      <th scope="col" className="px-2 py-1.5 font-medium">
                        Pass rate
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.cases.map((entry) => (
                      <tr key={entry.caseId} className="border-t">
                        <td className="px-2 py-1.5">
                          <span className="font-medium">{entry.caseId}</span>
                          {entry.title && entry.title !== entry.caseId ? (
                            <span className="block text-[11px] text-muted-foreground">
                              {entry.title}
                            </span>
                          ) : null}
                        </td>
                        <td className="px-2 py-1.5">{entry.passed}</td>
                        <td className="px-2 py-1.5">{entry.failed}</td>
                        <td className="px-2 py-1.5">{entry.runFailed}</td>
                        <td className="px-2 py-1.5">{entry.pending}</td>
                        <td className="px-2 py-1.5">
                          {formatScorecardPercent(entry.passRate)}
                          {entry.stable === false ? (
                            <Badge variant="outline" className="ml-1.5 text-status-warn">
                              flaky
                            </Badge>
                          ) : null}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ) : null}

          {data.failureReasons.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="font-medium text-xs">Failure reasons</h3>
              <div className="flex flex-wrap items-center gap-1.5">
                {data.failureReasons.map((reason) => (
                  <Badge key={reason.code} variant="outline">
                    {reason.code} · {reason.count}
                  </Badge>
                ))}
              </div>
            </div>
          ) : null}

          {data.warnings.length > 0 ? (
            <div className="flex flex-col gap-1.5">
              <h3 className="font-medium text-xs">Warnings</h3>
              <ul className="list-inside list-disc text-status-warn text-xs">
                {data.warnings.map((warning) => (
                  <li key={warning}>{warning}</li>
                ))}
              </ul>
            </div>
          ) : null}

          <details className="rounded-lg border bg-muted/10 px-2.5 py-2 text-xs">
            <summary className="cursor-pointer font-medium">Raw scorecard payload</summary>
            <pre className="mt-2 max-h-56 overflow-auto font-mono text-[11px] leading-relaxed">
              {JSON.stringify(scorecard.scorecard, null, 2)}
            </pre>
          </details>
        </>
      ) : (
        <p className="rounded-lg border border-status-warn/30 bg-status-warn/5 px-2.5 py-2 text-status-warn text-xs">
          This scorecard has no snapshot payload attached.
        </p>
      )}
    </div>
  );
}

export function EvalScorecardDetailDialog({
  orgId,
  scorecard,
  agentLabel,
  onClose,
}: {
  orgId: string;
  scorecard: EvalScorecard;
  agentLabel: string;
  onClose: () => void;
}) {
  const hasPayload = scorecard.scorecard !== null;
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-3xl" data-testid="eval-scorecard-detail-dialog">
        <DialogHeader>
          <DialogTitle>{scorecard.label || 'Benchmark scorecard'}</DialogTitle>
          <DialogDescription>
            Immutable scorecard snapshot · {shortHash(scorecard.suiteHash)} suite ·{' '}
            {shortHash(scorecard.variantHash)} variant
          </DialogDescription>
        </DialogHeader>
        <ScorecardDetailBody scorecard={scorecard} agentLabel={agentLabel} />
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={!hasPayload}
            onClick={() => {
              downloadScorecardJson(scorecard);
            }}
          >
            <DownloadIcon />
            Download JSON
          </Button>
          <Link
            to={studioPath.eval(orgId, scorecard.benchId)}
            className={buttonVariants({ variant: 'outline' })}
          >
            <ExternalLinkIcon />
            Open experiment
          </Link>
          <Button type="button" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
