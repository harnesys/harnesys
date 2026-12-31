import type { EvalExperimentReport } from '@harnesys/contracts';
import { Button } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { shortHash } from '../model/scorecard-format';
import type { ScorecardPublishCandidate } from '../model/scorecard-publish-eligibility';

export function EvalPublishConfirmDialog({
  report,
  selected,
  pending,
  errorMessage,
  onClose,
  onConfirm,
}: {
  report: EvalExperimentReport;
  selected: ScorecardPublishCandidate;
  pending: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !pending) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-lg" data-testid="eval-publish-confirm-dialog">
        <DialogHeader>
          <DialogTitle>Publish immutable scorecard?</DialogTitle>
          <DialogDescription>
            This action freezes the selected variant&apos;s snapshot into a permanent scorecard.
            Published scorecards cannot be edited or removed, even after suite or agent changes.
          </DialogDescription>
        </DialogHeader>
        <DialogBody className="gap-2 text-xs">
          <p className="rounded-lg border bg-muted/20 px-2.5 py-2">
            <span className="font-medium">{selected.label}</span>
            {report.suite ? (
              <span className="text-muted-foreground">
                {' '}
                · {report.suite.suiteKey} v{report.suite.version} · suite{' '}
                {shortHash(report.suite.hash)}
              </span>
            ) : null}
            {selected.variantHash ? (
              <span className="text-muted-foreground">
                {' '}
                · variant {shortHash(selected.variantHash)}
              </span>
            ) : null}
          </p>
          <ul className="list-inside list-disc text-muted-foreground">
            <li>Pins suite key, version and hash, plus the variant snapshot hash.</li>
            <li>Stores aggregates, per-case outcomes and failure counts only.</li>
            <li>Excludes events, transcripts, and secrets.</li>
            <li>Can be attached read-only to agent entries and exported as JSON.</li>
          </ul>
          {errorMessage ? (
            <p
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-2.5 py-2 text-destructive"
              role="alert"
            >
              Could not publish scorecard: {errorMessage}
            </p>
          ) : null}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" disabled={pending} onClick={onConfirm}>
            {pending ? 'Publishing…' : 'Publish immutable scorecard'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
