import { posix } from 'node:path';
import type {
  DoctorCheck,
  HostDownloadMode,
  HostFacts,
  HostFleetConfig,
  HostFleetConnectivity,
  HostServiceManager,
} from '@harnesys/contracts';
import type { PackageManager } from './provision-checks.ts';
import {
  depsScript,
  installedVersionOf,
  missingPackages,
  normalizeArch,
  normalizeOs,
  packageManagerOf,
  preflightBlockers,
  privilegeOf,
  serviceDecision,
  suggestedTunnelPort,
} from './provision-checks.ts';
import type { ServiceUnit } from './service-units.ts';
import { hostDataHome, hostEnvFile, serviceUnit } from './service-units.ts';

export type { PackageManager, Privilege } from './provision-checks.ts';

export const WORKER_SERVER_PORT = 47474;
export const AWAIT_NODE_TIMEOUT_MS = 90_000;

const LOOPBACK = '127.0.0.1';

export type ProvisionStepId =
  | 'preflight'
  | 'deps'
  | 'install'
  | 'configure'
  | 'service'
  | 'tunnel'
  | 'pair'
  | 'await-node'
  | 'link'
  | 'migrate-sources';

export type ProvisionStepKind =
  | 'preflight'
  | 'deps'
  | 'installer'
  | 'configure'
  | 'service'
  | 'relay-tunnel'
  | 'pair'
  | 'await-node'
  | 'link'
  | 'migrate-sources';

export type ProvisionSkipFlag =
  | 'installed-version-matches'
  | 'dependencies-present'
  | 'docker-present';

export interface ProvisionWizardChoices {
  connectivity: HostFleetConnectivity;
  tunnelPort?: number;
  serviceManager: HostServiceManager;
  installPrefix: string;
  downloadMode: HostDownloadMode;
  relayUrl: string;
  orgId: string;
  nodeName: string;
  docker?: boolean;
}

export interface ProvisionPlanInput {
  facts: HostFacts;
  checks: readonly DoctorCheck[];
  choices: ProvisionWizardChoices;
  relayVersion: string;
}

export interface ProvisionStepBase {
  id: ProvisionStepId;
  label: string;
  kind: ProvisionStepKind;
  warnings: readonly string[];
}

export interface PreflightStep extends ProvisionStepBase {
  kind: 'preflight';
  blockers: readonly string[];
}

export interface DepsStep extends ProvisionStepBase {
  kind: 'deps';
  manager: PackageManager | null;
  packages: readonly string[];
  script: string;
  sudo: boolean;
  skipWhen?: readonly ProvisionSkipFlag[];
}

export interface InstallerStep extends ProvisionStepBase {
  kind: 'installer';
  env: Record<string, string>;
  flags: readonly string[];
  prefix: string;
  sudo: boolean;
  skipWhen?: readonly ProvisionSkipFlag[];
}

export interface ConfigureStep extends ProvisionStepBase {
  kind: 'configure';
  env: Record<string, string>;
  envFile: string;
  dataHome: string;
}

export interface ServiceStep extends ProvisionStepBase {
  kind: 'service';
  unit: ServiceUnit;
}

export interface TunnelStep extends ProvisionStepBase {
  kind: 'relay-tunnel';
  connectivity: HostFleetConnectivity;
  tunnelPort: number;
}

export interface PairStep extends ProvisionStepBase {
  kind: 'pair';
  endpoint: string;
  serverPort: number;
  relayUrl: string;
}

export interface AwaitNodeStep extends ProvisionStepBase {
  kind: 'await-node';
  timeoutMs: number;
}

export interface LinkStep extends ProvisionStepBase {
  kind: 'link';
  orgId: string;
  nodeName: string;
  fleet: HostFleetConfig;
}

export interface MigrateSourcesStep extends ProvisionStepBase {
  kind: 'migrate-sources';
  nodeName: string;
}

export type ProvisionStep =
  | PreflightStep
  | DepsStep
  | InstallerStep
  | ConfigureStep
  | ServiceStep
  | TunnelStep
  | PairStep
  | AwaitNodeStep
  | LinkStep
  | MigrateSourcesStep;

function depsSkipFlags(docker: boolean): ProvisionSkipFlag[] {
  return docker ? ['dependencies-present', 'docker-present'] : ['dependencies-present'];
}

export function buildProvisionPlan(input: ProvisionPlanInput): ProvisionStep[] {
  const { facts, checks, choices, relayVersion } = input;
  const os = normalizeOs(facts.os);
  const arch = normalizeArch(facts.arch);
  const privilege = privilegeOf(checks);
  const missing = missingPackages(checks, choices.docker === true);
  const manager = packageManagerOf(facts.distro);
  const dataHome = hostDataHome(facts.home);
  const envFile = hostEnvFile(facts.home);
  const prefix =
    choices.installPrefix.trim() === ''
      ? posix.join(facts.home, '.local', 'bin')
      : choices.installPrefix;
  const installedVersion = installedVersionOf(checks);
  const decision = serviceDecision(checks, os, choices.serviceManager, privilege);
  const warnings: string[] = [];
  if (prefix !== facts.home && !prefix.startsWith(`${facts.home}/`)) {
    warnings.push(
      `the install prefix ${prefix} is outside the home directory; the installer needs write access to it`,
    );
  }

  const env: Record<string, string> = {
    HARNESYS_HOME: dataHome,
    SERVER_HOST: LOOPBACK,
    SERVER_PORT: String(WORKER_SERVER_PORT),
  };
  const installerEnv: Record<string, string> = {
    ...env,
    HARNESYS_VERSION: relayVersion,
    HARNESYS_PREFIX: prefix,
  };
  if (choices.downloadMode === 'upload') {
    installerEnv.HARNESYS_LOCAL_DIR = posix.join(dataHome, 'install');
  }
  const unit = serviceUnit({
    manager: decision.manager,
    prefix,
    home: facts.home,
    env,
    sudo: privilege === 'sudo' && decision.manager.startsWith('systemd'),
  });
  const tunnelPort = choices.tunnelPort ?? suggestedTunnelPort(checks) ?? undefined;
  const relayUrl =
    choices.connectivity === 'tunnel' && tunnelPort !== undefined
      ? `http://${LOOPBACK}:${tunnelPort}`
      : choices.relayUrl;
  const fleet: HostFleetConfig = {
    connectivity: choices.connectivity,
    tunnelPort,
    serviceManager: decision.manager,
    installPrefix: prefix,
    installedVersion: relayVersion,
    downloadMode: choices.downloadMode,
  };
  const blockers = preflightBlockers({
    facts,
    checks,
    connectivity: choices.connectivity,
    tunnelPort,
    relayUrl: choices.relayUrl,
    relayVersion,
    os,
    arch,
    privilege,
    manager,
    packages: missing,
  });

  const steps: ProvisionStep[] = [
    {
      id: 'preflight',
      kind: 'preflight',
      label: 'Check the target host',
      warnings: [],
      blockers,
    },
    {
      id: 'deps',
      kind: 'deps',
      label: 'Install system dependencies',
      warnings: [],
      manager,
      packages: missing,
      script:
        manager !== null && missing.length > 0
          ? depsScript(manager, missing, privilege === 'sudo')
          : '',
      sudo: privilege === 'sudo',
      skipWhen: missing.length === 0 ? depsSkipFlags(choices.docker === true) : undefined,
    },
    {
      id: 'install',
      kind: 'installer',
      label: 'Install the Harnesys binaries',
      warnings,
      env: installerEnv,
      flags: ['--no-path-hint'],
      prefix,
      sudo: false,
      skipWhen: installedVersion === relayVersion ? ['installed-version-matches'] : undefined,
    },
    {
      id: 'configure',
      kind: 'configure',
      label: 'Write the worker configuration',
      warnings: [],
      env,
      envFile,
      dataHome,
    },
    {
      id: 'service',
      kind: 'service',
      label: 'Install the worker service',
      warnings: decision.warnings,
      unit,
    },
  ];
  if (choices.connectivity === 'tunnel' && tunnelPort !== undefined) {
    steps.push({
      id: 'tunnel',
      kind: 'relay-tunnel',
      label: 'Open the reverse tunnel',
      warnings: [],
      connectivity: 'tunnel',
      tunnelPort,
    });
  }
  steps.push(
    {
      id: 'pair',
      kind: 'pair',
      label: 'Pair the worker with the relay',
      warnings: [],
      endpoint: `http://${LOOPBACK}:${WORKER_SERVER_PORT}/api/discovery/pair`,
      serverPort: WORKER_SERVER_PORT,
      relayUrl,
    },
    {
      id: 'await-node',
      kind: 'await-node',
      label: 'Wait for the node to come online',
      warnings: [],
      timeoutMs: AWAIT_NODE_TIMEOUT_MS,
    },
    {
      id: 'link',
      kind: 'link',
      label: 'Link the host to the fleet node',
      warnings: [],
      orgId: choices.orgId,
      nodeName: choices.nodeName,
      fleet,
    },
    {
      id: 'migrate-sources',
      kind: 'migrate-sources',
      label: 'Move SSH sources to the fleet node',
      warnings: [],
      nodeName: choices.nodeName,
    },
  );
  return steps;
}
