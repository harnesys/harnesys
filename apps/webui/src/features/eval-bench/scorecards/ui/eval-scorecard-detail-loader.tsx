import { useQuery } from '@tanstack/react-query';
import { evalScorecardQuery } from '@/shared/api/eval-lab-scorecards';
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
import { Spinner } from '@/shared/ui/spinner';
import { EvalScorecardDetailDialog } from './eval-scorecard-detail-dialog';

export function EvalScorecardDetailLoader({
  orgId,
  scorecardId,
  agentLabel,
  onClose,
}: {
  orgId: string;
  scorecardId: string;
  agentLabel: (agentId: string | null) => string;
  onClose: () => void;
}) {
  const query = useQuery(evalScorecardQuery(orgId, scorecardId));
  if (query.data) {
    return (
      <EvalScorecardDetailDialog
        orgId={orgId}
        scorecard={query.data}
        agentLabel={agentLabel(query.data.agentId)}
        onClose={onClose}
      />
    );
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) {
          onClose();
        }
      }}
    >
      <DialogContent className="sm:max-w-md" data-testid="eval-scorecard-detail-loading">
        <DialogHeader>
          <DialogTitle>Benchmark scorecard</DialogTitle>
          <DialogDescription>
            Loading the immutable scorecard snapshot linked from this URL.
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          {query.isPending ? (
            <div className="flex items-center justify-center py-8 text-muted-foreground">
              <Spinner className="size-5" />
            </div>
          ) : (
            <div className="flex flex-col items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <p className="text-destructive text-sm" role="alert">
                Could not load scorecard: {query.error?.message ?? 'Request failed'}
              </p>
              <Button variant="outline" size="sm" onClick={() => void query.refetch()}>
                Retry
              </Button>
            </div>
          )}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
