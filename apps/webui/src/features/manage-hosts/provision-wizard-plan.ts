import type { DoctorCheck, HostDoctorReport, HostFleetConnectivity } from '@harnesys/contracts';

export const DEPENDENCY_CHECK_IDS = ['download', 'tar', 'git'] as const;

export interface ProvisionPreviewStep {
  id: string;
  label: string;
}

const PREVIEW_STEPS: ProvisionPreviewStep[] = [
  { id: 'preflight', label: 'Check the target host' },
  { id: 'deps', label: 'Install system dependencies' },
  { id: 'install', label: 'Install the Harnesys binaries' },
  { id: 'configure', label: 'Write the worker configuration' },
  { id: 'service', label: 'Install the worker service' },
];

const PREVIEW_TAIL: ProvisionPreviewStep[] = [
  { id: 'pair', label: 'Pair the worker with the relay' },
  { id: 'await-node', label: 'Wait for the node to come online' },
  { id: 'link', label: 'Link the host to the fleet node' },
  { id: 'migrate-sources', label: 'Move SSH sources to the fleet node' },
];

export function previewProvisionSteps(connectivity: HostFleetConnectivity): ProvisionPreviewStep[] {
  if (connectivity === 'tunnel') {
    return [...PREVIEW_STEPS, { id: 'tunnel', label: 'Open the reverse tunnel' }, ...PREVIEW_TAIL];
  }
  return [...PREVIEW_STEPS, ...PREVIEW_TAIL];
}

export function doctorCheck(report: HostDoctorReport | null, id: string): DoctorCheck | null {
  if (!report) {
    return null;
  }
  return report.checks.find((check) => check.id === id) ?? null;
}

function checksOf(report: HostDoctorReport | null): DoctorCheck[] {
  return report ? report.checks : [];
}

export function defaultConnectivity(report: HostDoctorReport | null): HostFleetConnectivity {
  const relay = doctorCheck(report, 'relay-reachable');
  if (relay && (relay.status === 'warn' || relay.status === 'fail')) {
    return 'tunnel';
  }
  return 'direct';
}

export function suggestedTunnelPort(report: HostDoctorReport | null): number | null {
  const check = doctorCheck(report, 'tunnel-port');
  if (!check || check.status === 'fail') {
    return null;
  }
  const match = /port\s+(\d{1,5}).*free/i.exec(check.detail);
  if (!match) {
    return null;
  }
  const port = Number.parseInt(match[1] ?? '', 10);
  return port > 0 && port < 65_536 ? port : null;
}

export function dependencyChecks(report: HostDoctorReport | null): DoctorCheck[] {
  return checksOf(report).filter(
    (check) => DEPENDENCY_CHECK_IDS.some((id) => id === check.id) && check.status !== 'ok',
  );
}

export function privilegeCheck(report: HostDoctorReport | null): DoctorCheck | null {
  return doctorCheck(report, 'privilege');
}

export function blockingChecks(report: HostDoctorReport | null): DoctorCheck[] {
  return checksOf(report).filter(
    (check) =>
      check.status === 'fail' &&
      check.id !== 'tunnel-port' &&
      !DEPENDENCY_CHECK_IDS.some((id) => id === check.id),
  );
}

export interface PreflightBlockerInput {
  report: HostDoctorReport | null;
  connectivity: HostFleetConnectivity;
  tunnelPort: number | null;
  relayReachable: boolean;
}

export function provisionBlockers(input: PreflightBlockerInput): string[] {
  const blockers = blockingChecks(input.report).map((check) => check.detail);
  const privilege = privilegeCheck(input.report);
  if (
    dependencyChecks(input.report).length > 0 &&
    privilege !== null &&
    privilege.status !== 'ok'
  ) {
    blockers.push('Installing packages requires root or passwordless sudo.');
  }
  if (input.connectivity === 'tunnel' && input.tunnelPort === null) {
    blockers.push('A reverse tunnel needs a free port on the target.');
  }
  if (input.connectivity === 'direct' && !input.relayReachable) {
    blockers.push('The relay is not reachable from the target. Use a reverse tunnel.');
  }
  return blockers;
}

export function parsePort(value: string): number | null {
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const port = Number.parseInt(trimmed, 10);
  return port > 0 && port < 65_536 ? port : null;
}
