import type { EvalExperimentReport, EvalScorecard } from '@harnesys/contracts';
import { ExternalLinkIcon, UploadCloudIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { studioPath } from '@/shared/config/routes';
import { Button, buttonVariants } from '@/shared/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/shared/ui/card';
import { toast } from '@/shared/ui/toast';
import { shortHash } from '../model/scorecard-format';
import {
  type ScorecardPublishCandidate,
  type ScorecardPublishEligibility,
  scorecardPublishCandidates,
  scorecardPublishEligibility,
} from '../model/scorecard-publish-eligibility';
import { usePublishEvalScorecard } from '../model/use-eval-scorecards';
import { EvalPublishConfirmDialog } from './eval-publish-confirm-dialog';

function PublishedLinks({ orgId, scorecard }: { orgId: string; scorecard: EvalScorecard }) {
  return (
    <div
      className="flex flex-col gap-1.5 rounded-lg border border-status-ok/30 bg-status-ok/5 px-2.5 py-2"
      role="status"
      data-testid="eval-publish-success"
    >
      <p className="font-medium text-status-ok text-xs">Published immutable scorecard.</p>
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to={studioPath.evalScorecard(orgId, scorecard.id)}
          className={buttonVariants({ variant: 'outline', size: 'xs' })}
          data-testid="eval-publish-scorecard-link"
        >
          <ExternalLinkIcon />
          View scorecard: {scorecard.label}
        </Link>
        <Link
          to={studioPath.evalScorecards(orgId)}
          className={buttonVariants({ variant: 'ghost', size: 'xs' })}
        >
          All scorecards
        </Link>
      </div>
    </div>
  );
}

function blockersFor(
  eligibility: ScorecardPublishEligibility,
  selected: ScorecardPublishCandidate | null,
): string[] {
  const blockers = [...eligibility.blockers];
  if (selected && !selected.graded) {
    blockers.push('The selected variant has no graded trials yet.');
  }
  if (selected && selected.variantHash === null) {
    blockers.push('The selected variant has no snapshot hash.');
  }
  return blockers;
}

export function EvalPublishScorecardCard({
  orgId,
  benchId,
  report,
}: {
  orgId: string;
  benchId: string;
  report: EvalExperimentReport;
}) {
  const publish = usePublishEvalScorecard(orgId, benchId);
  const variantSelectId = useId();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [published, setPublished] = useState<EvalScorecard | null>(null);
  const eligibility = scorecardPublishEligibility(report);
  const candidates = scorecardPublishCandidates(report);
  const defaultCandidate =
    candidates.find((candidate) => candidate.graded) ?? candidates[0] ?? null;
  const [selectedParticipantId, setSelectedParticipantId] = useState(
    defaultCandidate?.participantId ?? '',
  );
  const selected =
    candidates.find((candidate) => candidate.participantId === selectedParticipantId) ??
    defaultCandidate;
  const blockers = blockersFor(eligibility, selected);
  const canPublish =
    eligibility.eligible && Boolean(selected?.graded) && Boolean(selected?.variantHash);

  const confirmPublish = () => {
    if (!selected) {
      return;
    }
    setErrorMessage(null);
    publish.mutate(
      { participantId: selected.participantId, variantId: selected.variantId },
      {
        onSuccess: (created) => {
          setConfirmOpen(false);
          setPublished(created);
          toast.add({ title: 'Scorecard published', description: created.label });
        },
        onError: (caught: unknown) => {
          setErrorMessage(caught instanceof Error ? caught.message : 'Could not publish scorecard');
        },
      },
    );
  };

  return (
    <Card data-testid="eval-publish-scorecard-card">
      <CardHeader>
        <CardTitle>Publish scorecard</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-muted-foreground text-xs">
          Publishing freezes one variant&apos;s snapshot for this experiment — suite version and
          hash, variant hash, aggregates, per-case outcomes and failure counts — into an immutable
          org-local scorecard. It cannot be edited or deleted, later suite or agent changes do not
          alter it, and it contains no events, transcripts or secrets.
        </p>
        {candidates.length > 0 ? (
          <label htmlFor={variantSelectId} className="flex max-w-md flex-col gap-1 text-xs">
            <span className="font-medium text-muted-foreground">Variant to publish</span>
            <select
              id={variantSelectId}
              className="h-7 rounded-lg border border-input bg-transparent px-2 text-sm"
              value={selected?.participantId ?? ''}
              disabled={publish.isPending}
              onChange={(event) => setSelectedParticipantId(event.target.value)}
            >
              {candidates.map((candidate) => (
                <option key={candidate.participantId} value={candidate.participantId}>
                  {candidate.label}
                  {candidate.graded ? '' : ' (ungraded)'}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={!canPublish || publish.isPending}
            title={
              canPublish
                ? 'Publish an immutable scorecard from this completed experiment'
                : (blockers[0] ?? 'This experiment cannot publish a scorecard yet')
            }
            onClick={() => {
              setErrorMessage(null);
              setConfirmOpen(true);
            }}
          >
            <UploadCloudIcon />
            Publish scorecard
          </Button>
          {canPublish && selected?.variantHash ? (
            <span className="text-muted-foreground text-xs">
              Snapshot for {selected.label} · variant {shortHash(selected.variantHash)}
            </span>
          ) : null}
        </div>
        {blockers.length > 0 ? (
          <ul
            className="list-inside list-disc text-status-warn text-xs"
            data-testid="eval-publish-blockers"
          >
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        ) : null}
        {published ? <PublishedLinks orgId={orgId} scorecard={published} /> : null}
      </CardContent>

      {confirmOpen && selected ? (
        <EvalPublishConfirmDialog
          report={report}
          selected={selected}
          pending={publish.isPending}
          errorMessage={errorMessage}
          onClose={() => setConfirmOpen(false)}
          onConfirm={confirmPublish}
        />
      ) : null}
    </Card>
  );
}
