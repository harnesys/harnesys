import type {
  DoctorCheck,
  DoctorCheckStatus,
  HostFacts,
  HostFleetConnectivity,
  HostServiceManager,
} from '@harnesys/contracts';

export type PackageManager = 'apt' | 'dnf' | 'apk' | 'pacman';
export type Privilege = 'root' | 'sudo' | 'none';

interface ServiceDecision {
  manager: HostServiceManager;
  warnings: string[];
}

export const DOCTOR_CHECK_IDS = {
  privilege: ['privilege'],
  serviceManager: ['service-manager'],
  linger: ['linger'],
  download: ['download'],
  tar: ['tar'],
  git: ['git'],
  docker: ['docker'],
  relay: ['relay-reachable'],
  release: ['release-asset'],
  version: ['harnesys-version'],
  tunnelPort: ['tunnel-port'],
} as const;

function normalizeCheckId(id: string): string {
  return id.trim().toLowerCase().replaceAll('_', '-');
}

function findCheck(
  checks: readonly DoctorCheck[],
  ids: readonly string[],
): DoctorCheck | undefined {
  const wanted = new Set(ids);
  return checks.find((check) => wanted.has(normalizeCheckId(check.id)));
}

function checkStatus(
  checks: readonly DoctorCheck[],
  ids: readonly string[],
): DoctorCheckStatus | null {
  return findCheck(checks, ids)?.status ?? null;
}

function checkOk(checks: readonly DoctorCheck[], ids: readonly string[]): boolean {
  return checkStatus(checks, ids) === 'ok';
}

function checkNotOk(checks: readonly DoctorCheck[], ids: readonly string[]): boolean {
  const status = checkStatus(checks, ids);
  return status !== null && status !== 'ok' && status !== 'info';
}

export function privilegeOf(checks: readonly DoctorCheck[]): Privilege {
  const privilege = findCheck(checks, DOCTOR_CHECK_IDS.privilege);
  if (privilege === undefined) {
    return 'sudo';
  }
  if (privilege.status !== 'ok') {
    return 'none';
  }
  return /root/i.test(privilege.detail) ? 'root' : 'sudo';
}

export function packageManagerOf(distro: string | undefined): PackageManager | null {
  const id = (distro ?? '').trim().toLowerCase();
  if (/^(ubuntu|debian|linuxmint|pop|raspbian|kali|elementary|zorin|devuan|mx)/.test(id)) {
    return 'apt';
  }
  if (/^(fedora|rhel|redhat|centos|rocky|almalinux|alma|amzn|oracle|ol)/.test(id)) {
    return 'dnf';
  }
  if (/^(alpine|postmarketos)/.test(id)) {
    return 'apk';
  }
  if (/^(arch|manjaro|endeavouros|artix|garuda)/.test(id)) {
    return 'pacman';
  }
  return null;
}

export function normalizeArch(arch: string): 'x64' | 'arm64' | null {
  switch (arch.trim().toLowerCase()) {
    case 'x86_64':
    case 'amd64':
    case 'x64':
      return 'x64';
    case 'aarch64':
    case 'arm64':
      return 'arm64';
    default:
      return null;
  }
}

export function normalizeOs(os: string): 'linux' | 'darwin' | null {
  switch (os.trim().toLowerCase()) {
    case 'linux':
      return 'linux';
    case 'darwin':
    case 'macos':
      return 'darwin';
    default:
      return null;
  }
}

export function missingPackages(checks: readonly DoctorCheck[], docker: boolean): string[] {
  const missing: string[] = [];
  if (!checkOk(checks, DOCTOR_CHECK_IDS.download)) {
    missing.push('curl');
  }
  if (!checkOk(checks, DOCTOR_CHECK_IDS.tar)) {
    missing.push('tar');
  }
  if (!checkOk(checks, DOCTOR_CHECK_IDS.git)) {
    missing.push('git');
  }
  if (docker && !checkOk(checks, DOCTOR_CHECK_IDS.docker)) {
    missing.push('docker');
  }
  if (missing.length > 0) {
    missing.push('ca-certificates');
  }
  return missing;
}

export function depsScript(
  manager: PackageManager,
  packages: readonly string[],
  sudo: boolean,
): string {
  const run = sudo ? 'sudo -n ' : '';
  const list = packages.join(' ');
  switch (manager) {
    case 'apt':
      return `${run}env DEBIAN_FRONTEND=noninteractive apt-get update -qq && ${run}env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends ${list}`;
    case 'dnf':
      return `${run}dnf install -y ${list}`;
    case 'apk':
      return `${run}apk add --no-cache ${list}`;
    case 'pacman':
      return `${run}pacman -Sy --noconfirm --needed ${list}`;
  }
}

const VERSION_DETAIL_RE = /(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/;

export function installedVersionOf(checks: readonly DoctorCheck[]): string | null {
  const check = findCheck(checks, DOCTOR_CHECK_IDS.version);
  if (check === undefined || check.status !== 'ok') {
    return null;
  }
  return VERSION_DETAIL_RE.exec(check.detail)?.[1] ?? null;
}

const TUNNEL_PORT_DETAIL_RE = /\bport\s+(\d{1,5})\b.*\bfree\b/i;

export function suggestedTunnelPort(checks: readonly DoctorCheck[]): number | null {
  const check = findCheck(checks, DOCTOR_CHECK_IDS.tunnelPort);
  if (check === undefined || check.status === 'fail') {
    return null;
  }
  const match = TUNNEL_PORT_DETAIL_RE.exec(check.detail);
  if (match === null) {
    return null;
  }
  const port = Number.parseInt(match[1] ?? '', 10);
  return Number.isInteger(port) && port > 0 && port < 65_536 ? port : null;
}

interface ServiceSignals {
  systemd: boolean;
  userServices: boolean;
  launchd: boolean;
}

function serviceSignals(
  checks: readonly DoctorCheck[],
  os: 'linux' | 'darwin' | null,
): ServiceSignals | null {
  const manager = findCheck(checks, DOCTOR_CHECK_IDS.serviceManager);
  if (manager === undefined || manager.status !== 'ok') {
    return null;
  }
  if (os === 'darwin') {
    return { systemd: false, userServices: false, launchd: true };
  }
  return {
    systemd: true,
    userServices:
      /user services are available/i.test(manager.detail) ||
      findCheck(checks, DOCTOR_CHECK_IDS.linger) !== undefined,
    launchd: false,
  };
}

function linuxDecision(
  checks: readonly DoctorCheck[],
  signals: ServiceSignals,
  chosen: HostServiceManager,
  privilege: Privilege,
): ServiceDecision {
  const wantsSystem = chosen === 'systemd-system' || chosen === 'launchd';
  if (wantsSystem && signals.systemd && privilege !== 'none') {
    return { manager: 'systemd-system', warnings: [] };
  }
  const warnings: string[] = [];
  if (wantsSystem && privilege === 'none') {
    warnings.push('no root or passwordless sudo: a system service cannot be installed');
  }
  if (wantsSystem && !signals.systemd) {
    warnings.push('systemd is not available on the target');
  }
  if (signals.userServices) {
    if (!checkOk(checks, DOCTOR_CHECK_IDS.linger)) {
      if (privilege === 'none') {
        warnings.push(
          'the user service starts at login; enable lingering with root to start it at boot',
        );
      } else {
        warnings.push('lingering is enabled so the user service starts at boot');
      }
    }
    return { manager: 'systemd-user', warnings };
  }
  warnings.push(
    'no supported service manager on the target; the worker has to be started manually',
  );
  return { manager: 'manual', warnings };
}

export function serviceDecision(
  checks: readonly DoctorCheck[],
  os: 'linux' | 'darwin' | null,
  chosen: HostServiceManager,
  privilege: Privilege,
): ServiceDecision {
  if (chosen === 'manual') {
    return { manager: 'manual', warnings: [] };
  }
  const signals = serviceSignals(checks, os);
  if (signals === null) {
    return {
      manager: 'manual',
      warnings: [
        'no supported service manager on the target; the worker has to be started manually',
      ],
    };
  }
  if (os === 'darwin') {
    return signals.launchd
      ? { manager: 'launchd', warnings: [] }
      : {
          manager: 'manual',
          warnings: ['launchd is unavailable on the target; the worker has to be started manually'],
        };
  }
  return linuxDecision(checks, signals, chosen, privilege);
}

interface PreflightInput {
  facts: HostFacts;
  checks: readonly DoctorCheck[];
  connectivity: HostFleetConnectivity;
  tunnelPort?: number;
  relayUrl: string;
  relayVersion: string;
  os: 'linux' | 'darwin' | null;
  arch: 'x64' | 'arm64' | null;
  privilege: Privilege;
  manager: PackageManager | null;
  packages: readonly string[];
}

export function preflightBlockers(input: PreflightInput): string[] {
  const { facts, checks, os, arch, privilege, manager, packages } = input;
  const blockers: string[] = [];
  if (input.relayVersion.trim() === '') {
    blockers.push('the relay version is unknown');
  }
  if (os === null) {
    blockers.push(`unsupported OS "${facts.os}": the installer covers Linux and macOS`);
  }
  if (arch === null) {
    blockers.push(
      `unsupported architecture "${facts.arch}": release assets exist for x64 and arm64`,
    );
  }
  if (packages.length > 0) {
    if (manager === null) {
      blockers.push(
        `unknown distribution "${facts.distro ?? 'unknown'}": no apt, dnf, apk or pacman mapping`,
      );
    }
    if (privilege === 'none') {
      blockers.push('installing packages requires root or passwordless sudo');
    }
  }
  if (input.connectivity === 'tunnel' && input.tunnelPort === undefined) {
    blockers.push('a reverse tunnel needs a free port on the target');
  }
  if (input.connectivity === 'direct' && checkNotOk(checks, DOCTOR_CHECK_IDS.relay)) {
    blockers.push(
      `the relay ${input.relayUrl} is not reachable from the target; use a reverse tunnel`,
    );
  }
  if (checkNotOk(checks, DOCTOR_CHECK_IDS.release)) {
    blockers.push(`release ${input.relayVersion} has no asset for this target`);
  }
  return blockers;
}
