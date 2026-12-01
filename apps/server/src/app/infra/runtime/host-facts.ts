import { existsSync, readFileSync } from 'node:fs';
import { arch, hostname, networkInterfaces, platform, release, userInfo } from 'node:os';
import type { RuntimePromptContainer } from 'harnesys';
import type { WorkspaceContainerPort } from '../../domain/process-runtime/workspace-container.port.ts';

const ADDRESS_LIMIT = 4;
const DOCKER_RESOLVER = '127.0.0.11';
const DESKTOP_ENV = 'HARNESYS_BUNDLED_ASSETS';

export interface LocalHostFacts {
  os: string;
  arch: string;
  hostname: string;
  user: string | null;
  shell: string | null;
  addresses: string[];
  desktop: boolean;
  inContainer: boolean;
  dockerDns: boolean;
  socketAvailable: boolean;
}

let cached: LocalHostFacts | null = null;

export function detectLocalHost(): LocalHostFacts {
  cached ??= readLocalHost();
  return cached;
}

export async function describeRunContainer(
  containers: WorkspaceContainerPort,
  containerId: string | undefined,
  image: string | undefined,
): Promise<RuntimePromptContainer | null> {
  if (containerId !== undefined) {
    const workspace = await containers.describe(containerId).catch(() => null);
    if (workspace !== null) {
      return workspace;
    }
    return { name: containerId.slice(0, 12), image: image ?? null, dockerDns: false };
  }
  const local = detectLocalHost();
  if (!local.inContainer) {
    return null;
  }
  const described = local.socketAvailable
    ? await containers.describe(local.hostname).catch(() => null)
    : null;
  if (described !== null) {
    return described;
  }
  return { name: local.hostname, image: null, dockerDns: local.dockerDns };
}

export function describeOs(platformName: string, releaseName: string): string {
  if (platformName === 'darwin') {
    return `macOS ${releaseName}`;
  }
  if (platformName === 'linux') {
    return `Linux ${releaseName}`;
  }
  if (platformName === 'win32') {
    return `Windows ${releaseName}`;
  }
  return `${platformName} ${releaseName}`.trim();
}

export function externalIpv4(groups: Record<string, OsInterfaceInfo[] | undefined>): string[] {
  const addresses = new Set<string>();
  for (const entries of Object.values(groups)) {
    for (const entry of entries ?? []) {
      if (addresses.size === ADDRESS_LIMIT) {
        return [...addresses];
      }
      if ((entry.family === 'IPv4' || entry.family === 4) && !entry.internal) {
        addresses.add(entry.address);
      }
    }
  }
  return [...addresses];
}

export function hasDockerResolver(resolvConf: string): boolean {
  return resolvConf
    .split('\n')
    .map((line) => line.trim())
    .some((line) => line.startsWith('nameserver') && line.split(/\s+/)[1] === DOCKER_RESOLVER);
}

export function isDesktopApp(env: Record<string, string | undefined>): boolean {
  return (env[DESKTOP_ENV] ?? '') !== '';
}

export interface OsInterfaceInfo {
  address: string;
  family: string | number;
  internal: boolean;
}

function readLocalHost(): LocalHostFacts {
  const inContainer = inDockerContainer();
  return {
    os: describeOs(platform(), release()),
    arch: arch(),
    hostname: hostname(),
    user: currentUser(),
    shell: (process.env.SHELL ?? '').trim() || null,
    addresses: externalIpv4(networkInterfaces()),
    desktop: isDesktopApp(process.env),
    inContainer,
    dockerDns: inContainer && hasDockerResolver(readResolvConf()),
    socketAvailable:
      inContainer && (existsSync('/var/run/docker.sock') || (process.env.DOCKER_HOST ?? '') !== ''),
  };
}

function inDockerContainer(): boolean {
  return existsSync('/.dockerenv') || readFile('/proc/1/cgroup').includes('docker');
}

function readResolvConf(): string {
  return readFile('/etc/resolv.conf');
}

function readFile(path: string): string {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return '';
  }
}

function currentUser(): string | null {
  try {
    return userInfo().username;
  } catch {
    return null;
  }
}
