import type {
  HostDoctorReport,
  HostDownloadMode,
  HostFleetConnectivity,
  HostView,
  ProvisionHostBody,
} from '@harnesys/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { runHostDoctor } from '@/shared/api/host-doctor';
import { hostJobQueryKey, provisionHost, uninstallHostWorker } from '@/shared/api/host-jobs';
import { hostsQueryKey } from '@/shared/api/hosts';
import type { DialogComponentProps } from '@/shared/services/overlay';
import { dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { openUninstallHostDialog } from './fleet-uninstall-dialog';
import { ConnectivityStep, DownloadStep } from './provision-wizard-choices';
import {
  blockingChecks,
  defaultConnectivity,
  parsePort,
  provisionBlockers,
  suggestedTunnelPort,
} from './provision-wizard-plan';
import { ProvisionPreflight } from './provision-wizard-preflight';
import { ProvisionReview } from './provision-wizard-review';
import { WizardRunPanel, WizardStepsFooter } from './provision-wizard-run';
import { useHostJob } from './use-host-job';

export interface ProvisionWizardData {
  orgId: string;
  host: HostView;
  relayUrl: string | null;
}

type WizardStage = 'preflight' | 'connectivity' | 'download' | 'review' | 'run';

const STAGES: WizardStage[] = ['preflight', 'connectivity', 'download', 'review'];

export function openProvisionWizard(data: ProvisionWizardData): Promise<boolean | null> {
  return dialog.open<boolean, ProvisionWizardData>(ProvisionWizard, {
    title: `Make ${data.host.name} a fleet node`,
    description: 'The relay installs and pairs a worker over SSH. Nothing changes until you start.',
    data,
    className: 'sm:max-w-2xl',
    testId: 'provision-wizard',
  });
}

function ProvisionWizard({ onResolve, data }: DialogComponentProps<boolean, ProvisionWizardData>) {
  const orgId = data?.orgId ?? '';
  const host = data?.host;
  const connectionId = host?.connection?.id ?? null;
  const queryClient = useQueryClient();
  const choicesReady = useRef(false);
  const [stage, setStage] = useState<WizardStage>(host?.jobId ? 'run' : 'preflight');
  const [attempt, setAttempt] = useState(0);
  const [connectivity, setConnectivity] = useState<HostFleetConnectivity>('direct');
  const [relayUrl, setRelayUrl] = useState('');
  const [tunnelPort, setTunnelPort] = useState('');
  const [downloadMode, setDownloadMode] = useState<HostDownloadMode>('remote');
  const [docker, setDocker] = useState(false);
  const [jobId, setJobId] = useState<string | null>(host?.jobId ?? null);
  const [body, setBody] = useState<ProvisionHostBody | null>(null);
  const [starting, setStarting] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const doctor = useQuery({
    queryKey: ['hosts', orgId, connectionId, 'doctor', attempt],
    queryFn: () => runHostDoctor(orgId, connectionId ?? ''),
    enabled: Boolean(connectionId),
    staleTime: Number.POSITIVE_INFINITY,
    refetchOnWindowFocus: false,
  });
  const report: HostDoctorReport | null = doctor.data ?? null;

  useEffect(() => {
    if (!report || choicesReady.current) {
      return;
    }
    choicesReady.current = true;
    setConnectivity(defaultConnectivity(report));
    const suggested = suggestedTunnelPort(report);
    setTunnelPort(suggested === null ? '' : String(suggested));
  }, [report]);

  const job = useHostJob(orgId, host?.id ?? '', jobId);
  const relayPlaceholder = data?.relayUrl ?? '';
  const port = parsePort(tunnelPort);
  const relayCheck = report?.checks.find((check) => check.id === 'relay-reachable') ?? null;
  const blockers = provisionBlockers({
    report,
    connectivity,
    tunnelPort: port,
    relayReachable: relayCheck?.status === 'ok',
  });
  const preflightBlocked = blockingChecks(report).length > 0;

  const buildBody = (): ProvisionHostBody => {
    const os = host?.connection?.facts?.os ?? '';
    return {
      connectivity,
      ...(connectivity === 'tunnel' && port !== null ? { tunnelPort: port } : {}),
      downloadMode,
      ...(relayUrl.trim().length > 0 ? { relayUrl: relayUrl.trim() } : {}),
      serviceManager: os === 'darwin' ? 'launchd' : 'systemd-system',
      ...(docker ? { docker: true } : {}),
    };
  };

  const start = async (nextBody: ProvisionHostBody) => {
    if (!host) {
      return;
    }
    setStarting(true);
    setStartError(null);
    try {
      const started = await provisionHost(orgId, host.id, nextBody);
      queryClient.setQueryData(hostJobQueryKey(orgId, host.id, started.id), started);
      setBody(nextBody);
      setJobId(started.id);
      setStage('run');
      await queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Could not start provisioning');
    } finally {
      setStarting(false);
    }
  };

  const uninstall = async () => {
    if (!host?.connection) {
      return;
    }
    const choice = await openUninstallHostDialog(host.name);
    if (!choice) {
      return;
    }
    setStarting(true);
    setStartError(null);
    try {
      const started = await uninstallHostWorker(orgId, host.connection.id, choice);
      queryClient.setQueryData(hostJobQueryKey(orgId, host.id, started.id), started);
      setBody(null);
      setJobId(started.id);
      await queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
    } catch (err) {
      setStartError(err instanceof Error ? err.message : 'Could not start the uninstall');
    } finally {
      setStarting(false);
    }
  };

  const index = STAGES.indexOf(stage);
  const goNext = () => {
    const following = STAGES[index + 1];
    if (following) {
      setStage(following);
    }
  };
  const goBack = () => {
    const previous = STAGES[index - 1];
    if (previous) {
      setStage(previous);
    }
  };

  if (!host) {
    return null;
  }

  return (
    <div className="flex flex-col gap-4" data-testid="provision-wizard-body">
      {startError ? (
        <SettingsErrorBanner message={startError} testId="provision-wizard-error" />
      ) : null}

      {stage === 'preflight' ? (
        <ProvisionPreflight
          report={report}
          loading={doctor.isPending}
          error={doctor.error}
          docker={docker}
          onDockerChange={setDocker}
          onRefresh={() => setAttempt((value) => value + 1)}
        />
      ) : null}

      {stage === 'connectivity' ? (
        <ConnectivityStep
          connectivity={connectivity}
          relayReachable={relayCheck?.status === 'ok'}
          relayUrl={relayUrl}
          relayPlaceholder={relayPlaceholder}
          tunnelPort={tunnelPort}
          suggestedPort={suggestedTunnelPort(report)}
          onConnectivityChange={setConnectivity}
          onRelayUrlChange={setRelayUrl}
          onTunnelPortChange={setTunnelPort}
        />
      ) : null}

      {stage === 'download' ? (
        <DownloadStep downloadMode={downloadMode} onDownloadModeChange={setDownloadMode} />
      ) : null}

      {stage === 'review' ? (
        <ProvisionReview
          connectivity={connectivity}
          downloadMode={downloadMode}
          relayUrl={relayUrl.trim() || relayPlaceholder}
          tunnelPort={tunnelPort}
          blockers={blockers}
        />
      ) : null}

      {stage === 'run' ? (
        <WizardRunPanel
          host={host}
          job={job.data}
          jobLoading={job.isPending}
          jobError={job.error}
          starting={starting}
          onRetry={() => void start(body ?? buildBody())}
          onUninstall={() => void uninstall()}
        />
      ) : null}

      {stage === 'run' ? (
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onResolve?.(job.data?.state === 'succeeded')}
            data-testid="provision-wizard-close"
          >
            Close
          </Button>
        </DialogFooter>
      ) : (
        <WizardStepsFooter
          isFirst={index === 0}
          isReview={stage === 'review'}
          starting={starting}
          canNext={
            !doctor.isPending &&
            doctor.error === null &&
            !preflightBlocked &&
            !(stage === 'connectivity' && connectivity === 'tunnel' && port === null)
          }
          blockers={blockers.length}
          onCancel={() => onResolve?.(false)}
          onBack={goBack}
          onNext={goNext}
          onStart={() => void start(buildBody())}
        />
      )}
    </div>
  );
}
