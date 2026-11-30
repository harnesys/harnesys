import type { DoctorCheck, DoctorCheckStatus, DoctorFix } from '@harnesys/contracts';
import {
  DOCTOR_MIN_DISK_KB,
  doctorValues,
  relayProbeCheck,
  tunnelPortCheck,
} from './doctor-checks.ts';

export interface DoctorParseOptions {
  appVersion: string;
  relayUrl?: string;
}

const SUPPORTED_ARCH = /^(x86_64|amd64|aarch64|arm64)$/;

export function parseDoctorOutput(output: string, options: DoctorParseOptions): DoctorCheck[] {
  const values = doctorValues(output);
  const os = (values.get('os') ?? '').toLowerCase();
  return [
    ok('ssh', 'SSH connection', 'The relay opened an SSH session to the host.'),
    osCheck(os, values),
    archCheck(values.get('arch')),
    privilegeCheck(values),
    downloadCheck(values),
    tarCheck(values),
    gitCheck(values),
    dockerCheck(values),
    serviceManagerCheck(os, values),
    ...lingerChecks(values),
    diskCheck(values),
    harnesysVersionCheck(values, options.appVersion),
    harnesysServiceCheck(values),
    sftpCheck(values),
    relayProbeCheck(values.get('relay_probe'), options.relayUrl),
    tunnelPortCheck(values),
  ];
}

function osCheck(os: string, values: ReadonlyMap<string, string>): DoctorCheck {
  if (os !== 'linux' && os !== 'darwin') {
    return fail(
      'os',
      'Operating system',
      os === ''
        ? 'The host did not report its operating system.'
        : `Unsupported operating system: ${os}.`,
    );
  }
  const name = os === 'darwin' ? 'macOS' : values.get('distro_name') || 'Linux';
  const kernel = values.get('kernel');
  const detail = kernel === undefined || kernel === '' ? name : `${name} (kernel ${kernel})`;
  return ok('os', 'Operating system', detail);
}

function archCheck(raw: string | undefined): DoctorCheck {
  const arch = (raw ?? '').toLowerCase();
  if (SUPPORTED_ARCH.test(arch)) {
    return ok('arch', 'Architecture', `${arch} is supported by the release assets.`);
  }
  return fail(
    'arch',
    'Architecture',
    arch === ''
      ? 'The host did not report its architecture.'
      : `Unsupported architecture: ${arch}.`,
  );
}

function privilegeCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  if (values.get('uid') === '0') {
    return ok('privilege', 'Privilege', 'The SSH user is root.');
  }
  if (values.get('sudo_n') === 'yes') {
    return ok('privilege', 'Privilege', 'Passwordless sudo is available.');
  }
  return warn(
    'privilege',
    'Privilege',
    'Root or a non-root user with passwordless sudo is required to install dependencies and the service.',
    'make-fleet-node',
  );
}

function downloadCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  if (values.get('curl') === 'yes') {
    return ok('download', 'Download tools', 'curl is available.');
  }
  if (values.get('wget') === 'yes') {
    return ok('download', 'Download tools', 'wget is available; curl is not installed.');
  }
  return fail(
    'download',
    'Download tools',
    'Neither curl nor wget is installed; the installer needs one of them.',
    'install-deps',
  );
}

function tarCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  return values.get('tar') === 'yes'
    ? ok('tar', 'Archive tools', 'tar is available.')
    : fail(
        'tar',
        'Archive tools',
        'tar is required to unpack the release payload.',
        'install-deps',
      );
}

function gitCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  return values.get('git') === 'yes'
    ? ok('git', 'Git', 'git is available.')
    : warn(
        'git',
        'Git',
        'git is not installed; it is recommended for source workflows.',
        'install-deps',
      );
}

function dockerCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  if (values.get('docker') !== 'yes') {
    return info('docker', 'Docker', 'Docker is not installed. Fleet runs do not require it.');
  }
  return values.get('docker_group') === 'yes'
    ? ok('docker', 'Docker', 'Docker is available and the SSH user is in the docker group.')
    : warn(
        'docker',
        'Docker',
        'Docker is available; the SSH user is not in the docker group, so docker needs sudo.',
      );
}

function serviceManagerCheck(os: string, values: ReadonlyMap<string, string>): DoctorCheck {
  if (os === 'darwin') {
    return values.get('launchd') === 'yes'
      ? ok('service-manager', 'Service manager', 'launchd is available.')
      : fail(
          'service-manager',
          'Service manager',
          'launchd is not available; the worker cannot run as a service on this host.',
        );
  }
  if (values.get('systemd') === 'yes') {
    const user = values.get('systemd_user') === 'yes' ? 'available' : 'not available';
    return ok(
      'service-manager',
      'Service manager',
      `systemd is available; user services are ${user}.`,
    );
  }
  return fail(
    'service-manager',
    'Service manager',
    'systemd is not available; the worker cannot be installed as a service.',
  );
}

function lingerChecks(values: ReadonlyMap<string, string>): DoctorCheck[] {
  if (values.get('systemd_user') !== 'yes') {
    return [];
  }
  const linger = values.get('linger') ?? 'unknown';
  if (linger === 'yes') {
    return [ok('linger', 'Linger', 'Linger is enabled, so the user service survives logout.')];
  }
  if (linger === 'no') {
    return [
      warn(
        'linger',
        'Linger',
        'Linger is disabled; a user service stops when the SSH session ends.',
        'make-fleet-node',
      ),
    ];
  }
  return [info('linger', 'Linger', 'Linger state was not reported.')];
}

function diskCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  const kb = Number.parseInt(values.get('disk_free_kb') ?? '', 10);
  if (!Number.isFinite(kb)) {
    return info('disk', 'Disk space', 'Free disk space on the home volume was not reported.');
  }
  if (kb < DOCTOR_MIN_DISK_KB) {
    return warn(
      'disk',
      'Disk space',
      `${formatDisk(kb)} free on the home volume; at least 512 MB is recommended.`,
    );
  }
  return ok('disk', 'Disk space', `${formatDisk(kb)} free on the home volume.`);
}

function harnesysVersionCheck(
  values: ReadonlyMap<string, string>,
  appVersion: string,
): DoctorCheck {
  const bin = values.get('harnesys_bin') ?? '';
  const installed = values.get('harnesys_version') ?? '';
  if (bin === '' && installed === '') {
    return info(
      'harnesys-version',
      'harnesys-host',
      'harnesys-host is not installed on this host.',
    );
  }
  if (installed === '') {
    return warn(
      'harnesys-version',
      'harnesys-host',
      `harnesys-host is installed at ${bin} but its version file is missing. The relay runs ${appVersion}.`,
      'make-fleet-node',
    );
  }
  if (installed === appVersion) {
    return ok('harnesys-version', 'harnesys-host', `Version ${installed} matches the relay.`);
  }
  return warn(
    'harnesys-version',
    'harnesys-host',
    `The host runs ${installed}; the relay runs ${appVersion}.`,
    'make-fleet-node',
  );
}

function harnesysServiceCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  const installed =
    (values.get('harnesys_bin') ?? '') !== '' || (values.get('harnesys_version') ?? '') !== '';
  const state = (values.get('harnesys_service') ?? 'unknown').toLowerCase();
  if (!installed) {
    return info('harnesys-service', 'harnesys-host service', 'No harnesys-host service yet.');
  }
  if (state === 'active' || state === 'running') {
    return ok(
      'harnesys-service',
      'harnesys-host service',
      `The harnesys-host service is ${state}.`,
    );
  }
  if (state === 'failed') {
    return warn(
      'harnesys-service',
      'harnesys-host service',
      'The harnesys-host service failed.',
      'make-fleet-node',
    );
  }
  if (state === 'inactive') {
    return info(
      'harnesys-service',
      'harnesys-host service',
      'The harnesys-host service is installed but not running.',
    );
  }
  return warn(
    'harnesys-service',
    'harnesys-host service',
    'The harnesys-host service state was not detected.',
    'make-fleet-node',
  );
}

function sftpCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  const state = values.get('sftp_subsystem') ?? 'unknown';
  if (state === 'yes') {
    return ok(
      'sftp',
      'SFTP subsystem',
      'The SFTP subsystem is enabled in the SSH server configuration.',
    );
  }
  if (state === 'no') {
    return warn(
      'sftp',
      'SFTP subsystem',
      'The SSH server has no SFTP subsystem; remote files are unavailable.',
    );
  }
  return info(
    'sftp',
    'SFTP subsystem',
    'The SFTP subsystem could not be verified from the SSH server configuration.',
  );
}

function check(
  id: string,
  label: string,
  status: DoctorCheckStatus,
  detail: string,
  fix?: DoctorFix,
): DoctorCheck {
  return fix === undefined ? { id, label, status, detail } : { id, label, status, detail, fix };
}

function ok(id: string, label: string, detail: string, fix?: DoctorFix): DoctorCheck {
  return check(id, label, 'ok', detail, fix);
}

function warn(id: string, label: string, detail: string, fix?: DoctorFix): DoctorCheck {
  return check(id, label, 'warn', detail, fix);
}

function fail(id: string, label: string, detail: string, fix?: DoctorFix): DoctorCheck {
  return check(id, label, 'fail', detail, fix);
}

function info(id: string, label: string, detail: string, fix?: DoctorFix): DoctorCheck {
  return check(id, label, 'info', detail, fix);
}

function formatDisk(kb: number): string {
  const gb = kb / (1024 * 1024);
  return gb >= 1 ? `${gb.toFixed(1)} GB` : `${Math.max(1, Math.round(kb / 1024))} MB`;
}
