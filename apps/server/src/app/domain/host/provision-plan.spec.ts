import { describe, expect, test } from 'bun:test';
import type { DoctorCheck, DoctorCheckStatus, HostFacts } from '@harnesys/contracts';
import {
  buildProvisionPlan,
  type DepsStep,
  type InstallerStep,
  type LinkStep,
  type PairStep,
  type PreflightStep,
  type ProvisionPlanInput,
  type ProvisionStep,
  type ProvisionStepId,
  type ProvisionWizardChoices,
  type ServiceStep,
  type TunnelStep,
} from './provision-plan.ts';
import { serviceUnit } from './service-units.ts';

const FACTS: HostFacts = {
  os: 'linux',
  arch: 'x86_64',
  distro: 'debian',
  home: '/home/deploy',
  shell: '/bin/bash',
  collectedAt: '2026-11-30T00:00:00.000Z',
};

function check(id: string, status: DoctorCheckStatus = 'ok', detail = ''): DoctorCheck {
  return { id, label: id, status, detail };
}

const READY: DoctorCheck[] = [
  check('privilege', 'ok', 'Passwordless sudo is available.'),
  check('download', 'ok', 'curl is available.'),
  check('tar', 'ok', 'tar is available.'),
  check('git', 'ok', 'git is available.'),
  check('docker', 'ok', 'Docker is available and the SSH user is in the docker group.'),
  check('service-manager', 'ok', 'systemd is available; user services are available.'),
  check('linger', 'ok', 'Linger is enabled, so the user service survives logout.'),
  check('relay-reachable', 'ok', 'The host reached https://relay.example.com (HTTP 204).'),
  check('release-asset', 'ok', 'Release asset harnesys-host-linux-x64 is published.'),
  check('harnesys-version', 'info', 'harnesys-host is not installed on this host.'),
];

const CHOICES: ProvisionWizardChoices = {
  connectivity: 'direct',
  serviceManager: 'systemd-system',
  installPrefix: '/home/deploy/.local/bin',
  downloadMode: 'remote',
  relayUrl: 'https://relay.example.com',
  orgId: '11111111-1111-4111-8111-111111111111',
  nodeName: 'vps-one',
};

interface PlanPatch {
  facts?: Partial<HostFacts>;
  checks?: DoctorCheck[];
  choices?: Partial<ProvisionWizardChoices>;
  relayVersion?: string;
}

function planWith(patch: PlanPatch = {}): ProvisionStep[] {
  const input: ProvisionPlanInput = {
    facts: { ...FACTS, ...patch.facts },
    checks: patch.checks ?? READY,
    choices: { ...CHOICES, ...patch.choices },
    relayVersion: patch.relayVersion ?? '0.18.0',
  };
  return buildProvisionPlan(input);
}

function step<T extends ProvisionStep>(steps: ProvisionStep[], id: ProvisionStepId): T {
  const found = steps.find((candidate) => candidate.id === id);
  if (found === undefined) {
    throw new Error(`missing step ${id}`);
  }
  return found as T;
}

function replace(checks: DoctorCheck[], next: DoctorCheck): DoctorCheck[] {
  return [...checks.filter((candidate) => candidate.id !== next.id), next];
}

function without(checks: DoctorCheck[], ...ids: string[]): DoctorCheck[] {
  return checks.filter((candidate) => !ids.includes(candidate.id));
}

const BASE_ORDER: ProvisionStepId[] = [
  'preflight',
  'deps',
  'install',
  'configure',
  'service',
  'pair',
  'await-node',
  'link',
  'migrate-sources',
];

describe('buildProvisionPlan', () => {
  test('ready host yields the full ordered plan with satisfied skips', () => {
    const steps = planWith();
    expect(steps.map((candidate) => candidate.id)).toEqual(BASE_ORDER);
    expect(step<PreflightStep>(steps, 'preflight').blockers).toEqual([]);
    const deps = step<DepsStep>(steps, 'deps');
    expect(deps.packages).toEqual([]);
    expect(deps.script).toBe('');
    expect(deps.skipWhen).toEqual(['dependencies-present']);
    const install = step<InstallerStep>(steps, 'install');
    expect(install.env).toEqual({
      HARNESYS_HOME: '/home/deploy/.harnesys',
      SERVER_HOST: '127.0.0.1',
      SERVER_PORT: '47474',
      HARNESYS_VERSION: '0.18.0',
      HARNESYS_PREFIX: '/home/deploy/.local/bin',
    });
    expect(install.flags).toEqual(['--no-path-hint']);
    expect(install.skipWhen).toBeUndefined();
    expect(step<ServiceStep>(steps, 'service').unit.manager).toBe('systemd-system');
  });

  test('system service unit carries env file, restart policy and exact commands', () => {
    const unit = step<ServiceStep>(planWith(), 'service').unit;
    expect(unit.path).toBe('/etc/systemd/system/harnesys-host.service');
    expect(unit.content).toContain('EnvironmentFile="/home/deploy/.harnesys/host.env"');
    expect(unit.content).toContain('ExecStart="/home/deploy/.local/bin/harnesys-host"');
    expect(unit.content).toContain('Restart=on-failure');
    expect(unit.content).toContain('StandardOutput=journal');
    expect(unit.content).toContain('WantedBy=multi-user.target');
    expect(unit.installScript).toContain('sudo -n systemctl daemon-reload');
    expect(unit.installScript).toContain('sudo -n systemctl enable harnesys-host.service');
    expect(unit.installScript).toContain('sudo -n systemctl restart harnesys-host.service');
    expect(unit.removeScript).toContain('sudo -n systemctl disable --now harnesys-host.service');
  });

  test('matching installed version and present docker skip deps and install', () => {
    const checks = replace(
      READY,
      check('harnesys-version', 'ok', 'Version 0.18.0 matches the relay.'),
    );
    const steps = planWith({ checks, choices: { docker: true } });
    expect(step<DepsStep>(steps, 'deps').skipWhen).toEqual([
      'dependencies-present',
      'docker-present',
    ]);
    expect(step<InstallerStep>(steps, 'install').skipWhen).toEqual(['installed-version-matches']);
  });

  test('missing tools install through the distro package manager with sudo', () => {
    const checks = without(READY, 'download', 'tar', 'git');
    const steps = planWith({ checks });
    expect(step<PreflightStep>(steps, 'preflight').blockers).toEqual([]);
    const deps = step<DepsStep>(steps, 'deps');
    expect(deps.packages).toEqual(['curl', 'tar', 'git', 'ca-certificates']);
    expect(deps.script).toBe(
      'sudo -n env DEBIAN_FRONTEND=noninteractive apt-get update -qq && sudo -n env DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends curl tar git ca-certificates',
    );
  });

  test('alpine, fedora and arch map to apk, dnf and pacman', () => {
    const checks = without(READY, 'tar');
    expect(
      step<DepsStep>(planWith({ facts: { distro: 'alpine' }, checks }), 'deps').script,
    ).toContain('apk add --no-cache tar ca-certificates');
    expect(
      step<DepsStep>(planWith({ facts: { distro: 'fedora' }, checks }), 'deps').script,
    ).toContain('dnf install -y tar ca-certificates');
    expect(
      step<DepsStep>(planWith({ facts: { distro: 'arch' }, checks }), 'deps').script,
    ).toContain('pacman -Sy --noconfirm --needed tar ca-certificates');
  });

  test('no sudo falls back to a user unit and enables lingering', () => {
    const checks = replace(
      replace(READY, check('privilege', 'warn', 'no passwordless sudo')),
      check('linger', 'warn', 'off'),
    );
    const steps = planWith({ checks });
    const service = step<ServiceStep>(steps, 'service');
    expect(service.unit.manager).toBe('systemd-user');
    expect(service.unit.path).toBe('/home/deploy/.config/systemd/user/harnesys-host.service');
    expect(service.unit.content).toContain('WantedBy=default.target');
    expect(service.unit.installScript).toContain('systemctl --user enable harnesys-host.service');
    expect(service.warnings.join(' ')).toContain('starts at login');
  });

  test('no sudo blocks dependency installation', () => {
    const checks = without(
      replace(READY, check('privilege', 'warn', 'no passwordless sudo')),
      'git',
    );
    const preflight = step<PreflightStep>(planWith({ checks }), 'preflight');
    expect(preflight.blockers.join(' ')).toContain('requires root or passwordless sudo');
  });

  test('a failing doctor service manager forces the manual service', () => {
    const checks = replace(
      READY,
      check('service-manager', 'fail', 'systemd is not available; the worker cannot be run.'),
    );
    const service = step<ServiceStep>(planWith({ checks }), 'service');
    expect(service.unit.manager).toBe('manual');
    expect(service.warnings.join(' ')).toContain('no supported service manager');
  });

  test('a doctor service manager without user services falls back to manual', () => {
    const checks = replace(
      replace(
        without(READY, 'linger'),
        check('service-manager', 'ok', 'systemd is available; user services are not available.'),
      ),
      check('privilege', 'warn', 'no passwordless sudo'),
    );
    const service = step<ServiceStep>(planWith({ checks }), 'service');
    expect(service.unit.manager).toBe('manual');
    expect(service.warnings.join(' ')).toContain('no root or passwordless sudo');
  });

  test('unknown distro blocks dependencies when packages are missing', () => {
    const checks = without(READY, 'git');
    const steps = planWith({ facts: { distro: 'plan9' }, checks });
    expect(step<DepsStep>(steps, 'deps').manager).toBeNull();
    expect(step<PreflightStep>(steps, 'preflight').blockers.join(' ')).toContain(
      'unknown distribution',
    );
  });

  test('darwin renders a launchd agent', () => {
    const checks = replace(READY, check('service-manager', 'ok', 'launchd is available.'));
    const facts: Partial<HostFacts> = {
      os: 'darwin',
      arch: 'arm64',
      distro: undefined,
      home: '/Users/deploy',
    };
    const service = step<ServiceStep>(planWith({ facts, checks }), 'service');
    expect(service.unit.manager).toBe('launchd');
    expect(service.unit.path).toBe('/Users/deploy/Library/LaunchAgents/com.harnesys.host.plist');
    expect(service.unit.content).toContain('<key>EnvironmentVariables</key>');
    expect(service.unit.content).toContain('<string>127.0.0.1</string>');
    expect(service.unit.content).toContain('<key>KeepAlive</key>');
    expect(service.unit.installScript).toContain('launchctl bootstrap "gui/$(id -u)"');
    expect(service.unit.installScript).toContain(
      'launchctl kickstart -k "gui/$(id -u)/com.harnesys.host"',
    );
  });

  test('tunnel connectivity inserts the tunnel step and points pairing at loopback', () => {
    const steps = planWith({ choices: { connectivity: 'tunnel', tunnelPort: 22022 } });
    expect(steps.map((candidate) => candidate.id)).toEqual([
      ...BASE_ORDER.slice(0, 5),
      'tunnel',
      ...BASE_ORDER.slice(5),
    ]);
    const tunnel = step<TunnelStep>(steps, 'tunnel');
    expect(tunnel.tunnelPort).toBe(22022);
    const pair = step<PairStep>(steps, 'pair');
    expect(pair.endpoint).toBe('http://127.0.0.1:47474/api/discovery/pair');
    expect(pair.relayUrl).toBe('http://127.0.0.1:22022');
    expect(step<LinkStep>(steps, 'link').fleet.tunnelPort).toBe(22022);
  });

  test('doctor suggests the free tunnel port when the wizard has none', () => {
    const checks = replace(
      READY,
      check('tunnel-port', 'info', 'Port 42000 is free for the reverse tunnel.'),
    );
    const steps = planWith({ checks, choices: { connectivity: 'tunnel' } });
    expect(step<PreflightStep>(steps, 'preflight').blockers).toEqual([]);
    expect(step<TunnelStep>(steps, 'tunnel').tunnelPort).toBe(42000);
    expect(step<PairStep>(steps, 'pair').relayUrl).toBe('http://127.0.0.1:42000');
  });

  test('tunnel without a port blocks preflight and omits the step', () => {
    const steps = planWith({ choices: { connectivity: 'tunnel' } });
    expect(steps.map((candidate) => candidate.id)).not.toContain('tunnel');
    expect(step<PreflightStep>(steps, 'preflight').blockers.join(' ')).toContain('free port');
  });

  test('direct connectivity blocked by an unreachable relay asks for a tunnel', () => {
    const checks = replace(READY, check('relay-reachable', 'fail', 'HTTP 000'));
    const preflight = step<PreflightStep>(planWith({ checks }), 'preflight');
    expect(preflight.blockers.join(' ')).toContain('use a reverse tunnel');
  });

  test('upload mode hands the installer a local staging directory', () => {
    const steps = planWith({ choices: { downloadMode: 'upload' } });
    const install = step<InstallerStep>(steps, 'install');
    expect(install.env.HARNESYS_LOCAL_DIR).toBe('/home/deploy/.harnesys/install');
    expect(step<LinkStep>(steps, 'link').fleet.downloadMode).toBe('upload');
  });

  test('unsupported os and arch block preflight', () => {
    const preflight = step<PreflightStep>(
      planWith({ facts: { os: 'freebsd', arch: 'riscv64' } }),
      'preflight',
    );
    expect(preflight.blockers.join(' ')).toContain('unsupported OS');
    expect(preflight.blockers.join(' ')).toContain('unsupported architecture');
  });
});

describe('serviceUnit escaping', () => {
  test('systemd quotes paths with spaces and shell quotes unit paths', () => {
    const unit = serviceUnit({
      manager: 'systemd-system',
      prefix: '/opt/my apps',
      home: '/home/deploy & co',
      env: { SERVER_PORT: '47474' },
      sudo: true,
    });
    expect(unit.content).toContain('ExecStart="/opt/my apps/harnesys-host"');
    expect(unit.content).toContain('WorkingDirectory="/opt/my apps"');
    expect(unit.installScript).toContain("sudo -n tee '/etc/systemd/system/harnesys-host.service'");
  });

  test('launchd escapes XML ampersands', () => {
    const unit = serviceUnit({
      manager: 'launchd',
      prefix: '/opt/my apps',
      home: '/Users/deploy & co',
      env: { HARNESYS_HOME: '/Users/deploy & co/.harnesys' },
      sudo: false,
    });
    expect(unit.content).toContain('&amp;');
    expect(unit.content).not.toContain(' & ');
  });

  test('manual unit single-quotes the binary path', () => {
    const unit = serviceUnit({
      manager: 'manual',
      prefix: "/opt/it's",
      home: '/home/deploy',
      env: { SERVER_PORT: '47474' },
      sudo: false,
    });
    expect(unit.path).toBe('');
    expect(unit.content).toContain("'/opt/it'\\''s/harnesys-host'");
    expect(unit.installScript).toContain("'/opt/it'\\''s/harnesys-host'");
  });
});
