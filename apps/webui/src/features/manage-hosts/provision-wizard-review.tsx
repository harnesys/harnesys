import type { HostDownloadMode, HostFleetConnectivity } from '@harnesys/contracts';
import { AlertTriangleIcon, CheckCircle2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { previewProvisionSteps } from './provision-wizard-plan';

interface ProvisionReviewProps {
  connectivity: HostFleetConnectivity;
  downloadMode: HostDownloadMode;
  relayUrl: string;
  tunnelPort: string;
  blockers: string[];
}

export function ProvisionReview({
  connectivity,
  downloadMode,
  relayUrl,
  tunnelPort,
  blockers,
}: ProvisionReviewProps) {
  const steps = previewProvisionSteps(connectivity);

  return (
    <div className="flex flex-col gap-3" data-testid="provision-review">
      <div className="flex flex-col gap-0.5">
        <p className="font-medium text-sm">Review plan</p>
        <p className="text-muted-foreground text-xs">
          The server runs these steps in order over SSH. Finished steps are skipped on retry.
        </p>
      </div>

      <ol
        className="flex flex-col divide-y divide-border/60 rounded-lg border"
        data-testid="provision-plan"
      >
        {steps.map((step, index) => (
          <li key={step.id} className="flex items-center gap-3 px-3 py-2">
            <span className="w-5 shrink-0 text-muted-foreground text-xs tabular-nums">
              {index + 1}
            </span>
            <span className="min-w-0 flex-1 text-sm">{step.label}</span>
          </li>
        ))}
      </ol>

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-muted-foreground text-xs">
        <span>Connectivity: {connectivity === 'tunnel' ? 'Reverse tunnel' : 'Direct'}</span>
        <span>
          Download: {downloadMode === 'upload' ? 'Upload from the relay' : 'On the remote server'}
        </span>
        <span>Relay: {relayUrl || 'relay default'}</span>
        {connectivity === 'tunnel' && tunnelPort ? <span>Tunnel port: {tunnelPort}</span> : null}
      </div>

      {blockers.length > 0 ? (
        <div
          className="flex flex-col gap-1 rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2"
          data-testid="provision-blockers"
        >
          <p className="flex items-center gap-1.5 font-medium text-destructive text-sm">
            <AlertTriangleIcon className="size-3.5" />
            Fix these before provisioning
          </p>
          <ul className="list-disc pl-4 text-xs">
            {blockers.map((blocker) => (
              <li key={blocker}>{blocker}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p
          className="flex items-center gap-1.5 text-status-ok text-xs"
          data-testid="provision-ready"
        >
          <CheckCircle2Icon className="size-3.5" />
          Preflight passed. Provisioning changes nothing until you start it.
        </p>
      )}

      <div className="flex flex-col gap-1">
        <Button type="button" variant="outline" size="sm" className="w-fit" disabled>
          View script
        </Button>
        <p className="text-muted-foreground text-xs">
          The server builds the installer scripts at run time, so there is no script preview.
        </p>
      </div>
    </div>
  );
}
