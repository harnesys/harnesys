import { describe, expect, it } from 'bun:test';
import type { DoctorCheck, DoctorCheckStatus } from '@harnesys/contracts';
import {
  relayProbeCheck,
  releaseAssetCheck,
  releaseAssetTarget,
  tunnelPortCheck,
} from './doctor-checks.ts';
import { parseDoctorOutput } from './doctor-parser.ts';

type ExpectedStatuses = Record<string, DoctorCheckStatus>;

interface DoctorFixture {
  name: string;
  lines: readonly string[];
  appVersion: string;
  expected: ExpectedStatuses;
}

const HEALTHY_LINUX: DoctorFixture = {
  name: 'root Linux host with every dependency',
  lines: [
    'os=Linux',
    'arch=x86_64',
    'kernel=6.8.0-45-generic',
    'home=/root',
    'shell=/bin/bash',
    'uid=0',
    'distro_id=ubuntu',
    'distro_name=Ubuntu 24.04.1 LTS',
    'sudo_n=yes',
    'curl=yes',
    'wget=no',
    'tar=yes',
    'git=yes',
    'docker=yes',
    'docker_group=yes',
    'systemd=yes',
    'systemd_user=no',
    'linger=no',
    'launchd=no',
    'disk_free_kb=52428800',
    'harnesys_bin=/usr/local/bin/harnesys-host',
    'harnesys_version=0.18.0',
    'harnesys_service=active',
    'sftp_subsystem=yes',
    'relay_probe=200',
    'port_scan=ss',
    ...portLines([42001, 42002, 42003, 42004, 42005, 42006, 42007, 42008, 42009]),
  ],
  appVersion: '0.18.0',
  expected: {
    ssh: 'ok',
    os: 'ok',
    arch: 'ok',
    privilege: 'ok',
    download: 'ok',
    tar: 'ok',
    git: 'ok',
    docker: 'ok',
    'service-manager': 'ok',
    disk: 'ok',
    'harnesys-version': 'ok',
    'harnesys-service': 'ok',
    sftp: 'ok',
    'relay-reachable': 'ok',
    'tunnel-port': 'info',
  },
};

const WARNINGS_MACOS: DoctorFixture = {
  name: 'non-root macOS host without sudo or harnesys',
  lines: [
    'os=Darwin',
    'arch=arm64',
    'kernel=23.6.0',
    'home=/Users/deploy',
    'shell=/bin/zsh',
    'uid=501',
    'sudo_n=no',
    'curl=no',
    'wget=yes',
    'tar=yes',
    'git=no',
    'docker=no',
    'docker_group=no',
    'systemd=no',
    'systemd_user=no',
    'linger=unknown',
    'launchd=yes',
    'disk_free_kb=204800',
    'harnesys_bin=',
    'harnesys_version=',
    'harnesys_service=inactive',
    'sftp_subsystem=unknown',
    'relay_probe=000',
    'port_scan=netstat',
    ...portLines([]),
  ],
  appVersion: '0.18.0',
  expected: {
    ssh: 'ok',
    os: 'ok',
    arch: 'ok',
    privilege: 'warn',
    download: 'ok',
    tar: 'ok',
    git: 'warn',
    docker: 'info',
    'service-manager': 'ok',
    disk: 'warn',
    'harnesys-version': 'info',
    'harnesys-service': 'info',
    sftp: 'info',
    'relay-reachable': 'warn',
    'tunnel-port': 'fail',
  },
};

const BROKEN_LINUX: DoctorFixture = {
  name: 'Linux host with missing dependencies and an outdated worker',
  lines: [
    'os=Linux',
    'arch=riscv64',
    'kernel=6.1.0',
    'home=/home/deploy',
    'shell=/bin/sh',
    'uid=1000',
    'sudo_n=no',
    'curl=no',
    'wget=no',
    'tar=no',
    'git=no',
    'docker=no',
    'docker_group=no',
    'systemd=no',
    'systemd_user=no',
    'linger=unknown',
    'launchd=no',
    'disk_free_kb=',
    'harnesys_bin=/opt/harnesys/harnesys-host',
    'harnesys_version=0.17.0',
    'harnesys_service=failed',
    'sftp_subsystem=no',
    'relay_probe=404',
    'port_scan=none',
  ],
  appVersion: '0.18.0',
  expected: {
    ssh: 'ok',
    os: 'ok',
    arch: 'fail',
    privilege: 'warn',
    download: 'fail',
    tar: 'fail',
    git: 'warn',
    docker: 'info',
    'service-manager': 'fail',
    disk: 'info',
    'harnesys-version': 'warn',
    'harnesys-service': 'warn',
    sftp: 'warn',
    'relay-reachable': 'warn',
    'tunnel-port': 'info',
  },
};

const FIXTURES: readonly DoctorFixture[] = [HEALTHY_LINUX, WARNINGS_MACOS, BROKEN_LINUX];

describe('parseDoctorOutput', () => {
  for (const fixture of FIXTURES) {
    it(`maps ${fixture.name}`, () => {
      const checks = parseDoctorOutput(fixture.lines.join('\n'), {
        appVersion: fixture.appVersion,
      });
      expect(statuses(checks)).toMatchObject(fixture.expected);
      for (const check of checks) {
        expect(check.label.length).toBeGreaterThan(0);
        expect(check.detail.length).toBeGreaterThan(0);
      }
    });
  }

  it('reports a version mismatch as a warning with the make-fleet-node action', () => {
    const checks = parseDoctorOutput(BROKEN_LINUX.lines.join('\n'), { appVersion: '0.18.0' });
    const version = byId(checks, 'harnesys-version');
    expect(version.status).toBe('warn');
    expect(version.detail).toContain('0.17.0');
    expect(version.detail).toContain('0.18.0');
    expect(version.fix).toBe('make-fleet-node');
  });

  it('marks an unsupported OS as failed', () => {
    const checks = parseDoctorOutput(['os=FreeBSD', 'arch=x86_64'].join('\n'), {
      appVersion: '0.18.0',
    });
    expect(byId(checks, 'os').status).toBe('fail');
  });

  it('warns about disabled linger for user services', () => {
    const checks = parseDoctorOutput(
      [
        'os=Linux',
        'arch=x86_64',
        'uid=1000',
        'sudo_n=no',
        'systemd=yes',
        'systemd_user=yes',
        'linger=no',
      ].join('\n'),
      { appVersion: '0.18.0' },
    );
    expect(byId(checks, 'linger').status).toBe('warn');
    expect(byId(checks, 'linger').fix).toBe('make-fleet-node');
  });
});

describe('releaseAssetTarget', () => {
  it('normalizes Linux x86_64 to the x64 release asset', () => {
    const target = releaseAssetTarget('0.18.0', 'Linux', 'x86_64');
    expect(target).toEqual({
      os: 'linux',
      arch: 'x64',
      asset: 'harnesys-host-linux-x64',
      url: 'https://github.com/harnesys/harnesys/releases/download/v0.18.0/harnesys-host-linux-x64',
    });
  });

  it('normalizes Darwin arm64 to the arm64 release asset', () => {
    const target = releaseAssetTarget('0.18.0', 'darwin', 'aarch64');
    expect(target?.asset).toBe('harnesys-host-darwin-arm64');
  });

  it('returns null for an unsupported platform', () => {
    expect(releaseAssetTarget('0.18.0', 'freebsd', 'x86_64')).toBeNull();
    expect(releaseAssetTarget('0.18.0', 'linux', 'riscv64')).toBeNull();
  });

  it('maps probe states to check statuses', () => {
    const target = releaseAssetTarget('0.18.0', 'linux', 'x86_64');
    if (target === null) {
      throw new Error('expected a release target');
    }
    expect(releaseAssetCheck({ target, version: '0.18.0', state: 'available' }).status).toBe('ok');
    expect(releaseAssetCheck({ target, version: '0.18.0', state: 'missing' }).status).toBe('fail');
    const unknown = releaseAssetCheck({
      target,
      version: '0.18.0',
      state: 'unknown',
      responseStatus: 503,
    });
    expect(unknown.status).toBe('info');
    expect(unknown.detail).toContain('503');
  });
});

describe('relay and tunnel checks', () => {
  it('accepts 2xx and 3xx relay probes and warns on network failures', () => {
    expect(relayProbeCheck('200', 'http://relay.test').status).toBe('ok');
    expect(relayProbeCheck('302', 'http://relay.test').status).toBe('ok');
    const offline = relayProbeCheck('000', 'http://relay.test');
    expect(offline.status).toBe('warn');
    expect(offline.fix).toBe('make-fleet-node');
  });

  it('reports the first free tunnel port', () => {
    const check = tunnelPortCheck(
      new Map([
        ['port_scan', 'ss'],
        ['port_42000', 'busy'],
        ['port_42001', 'busy'],
        ['port_42002', 'free'],
      ]),
    );
    expect(check.status).toBe('info');
    expect(check.detail).toContain('42002');
  });

  it('fails when every tunnel port is busy and stays honest without a scan tool', () => {
    expect(tunnelPortCheck(new Map([['port_scan', 'ss'], ...busyPorts()])).status).toBe('fail');
    const unscanned = tunnelPortCheck(new Map([['port_scan', 'none']]));
    expect(unscanned.status).toBe('info');
    expect(unscanned.detail).toContain('ss and netstat');
  });
});

function portLines(free: readonly number[]): string[] {
  return Array.from({ length: 10 }, (_value, index) => {
    const port = 42000 + index;
    return `port_${port}=${free.includes(port) ? 'free' : 'busy'}`;
  });
}

function busyPorts(): Array<[string, string]> {
  return Array.from({ length: 10 }, (_value, index) => [`port_${42000 + index}`, 'busy']);
}

function statuses(checks: readonly DoctorCheck[]): Record<string, DoctorCheckStatus> {
  return Object.fromEntries(checks.map((check) => [check.id, check.status]));
}

function byId(checks: readonly DoctorCheck[], id: string): DoctorCheck {
  const check = checks.find((candidate) => candidate.id === id);
  if (check === undefined) {
    throw new Error(`missing check ${id}`);
  }
  return check;
}
