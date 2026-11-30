import type { DoctorCheck } from '@harnesys/contracts';

export const DOCTOR_MIN_DISK_KB = 512 * 1024;

export const TUNNEL_PORT_START = 42000;

export const TUNNEL_PORT_END = 42009;

export interface ReleaseAssetTarget {
  os: 'linux' | 'darwin';
  arch: 'x64' | 'arm64';
  asset: string;
  url: string;
}

export type ReleaseAssetState = 'available' | 'missing' | 'unknown';

export interface ReleaseAssetProbe {
  target: ReleaseAssetTarget;
  version: string;
  state: ReleaseAssetState;
  responseStatus?: number;
}

export function doctorValues(output: string): Map<string, string> {
  const values = new Map<string, string>();
  for (const line of output.split('\n')) {
    const separator = line.indexOf('=');
    if (separator <= 0) {
      continue;
    }
    values.set(line.slice(0, separator).trim(), line.slice(separator + 1).trim());
  }
  return values;
}

export function releaseAssetTarget(
  version: string,
  os: string,
  arch: string,
): ReleaseAssetTarget | null {
  const normalizedOs = normalizeOs(os);
  if (normalizedOs === null) {
    return null;
  }
  const normalizedArch = normalizeArch(arch);
  if (normalizedArch === null) {
    return null;
  }
  const asset = `harnesys-host-${normalizedOs}-${normalizedArch}`;
  return {
    os: normalizedOs,
    arch: normalizedArch,
    asset,
    url: `https://github.com/harnesys/harnesys/releases/download/v${version}/${asset}`,
  };
}

export function releaseAssetCheck(probe: ReleaseAssetProbe): DoctorCheck {
  const base = { id: 'release-asset', label: 'Release asset' } as const;
  if (probe.state === 'available') {
    return {
      ...base,
      status: 'ok',
      detail: `Release asset ${probe.target.asset} is published for v${probe.version}.`,
    };
  }
  if (probe.state === 'missing') {
    return {
      ...base,
      status: 'fail',
      detail: `No release asset ${probe.target.asset} for v${probe.version} on GitHub releases.`,
    };
  }
  const suffix = probe.responseStatus === undefined ? '' : ` (HTTP ${probe.responseStatus})`;
  return {
    ...base,
    status: 'info',
    detail: `Could not check the GitHub release asset${suffix}.`,
  };
}

export function relayProbeCheck(raw: string | undefined, relayUrl?: string): DoctorCheck {
  const code = raw?.trim() ?? '';
  const target = relayUrl === undefined ? 'the relay' : relayUrl;
  if (/^[23]\d\d$/.test(code)) {
    return {
      id: 'relay-reachable',
      label: 'Relay reachable',
      status: 'ok',
      detail: `The host reached ${target} (HTTP ${code}).`,
    };
  }
  if (code === '' || code === '000') {
    return {
      id: 'relay-reachable',
      label: 'Relay reachable',
      status: 'warn',
      detail: `The host could not reach ${target}. Use a reverse tunnel when the relay is behind NAT.`,
      fix: 'make-fleet-node',
    };
  }
  return {
    id: 'relay-reachable',
    label: 'Relay reachable',
    status: 'warn',
    detail: `The host reached ${target} with HTTP ${code}; the health endpoint must answer 2xx or 3xx.`,
    fix: 'make-fleet-node',
  };
}

export function tunnelPortCheck(values: ReadonlyMap<string, string>): DoctorCheck {
  if (values.get('port_scan') === 'none') {
    return {
      id: 'tunnel-port',
      label: 'Tunnel port',
      status: 'info',
      detail: 'Tunnel port availability was not checked because ss and netstat are missing.',
    };
  }
  const free: number[] = [];
  const busy: number[] = [];
  for (let port = TUNNEL_PORT_START; port <= TUNNEL_PORT_END; port += 1) {
    const state = values.get(`port_${port}`);
    if (state === 'free') {
      free.push(port);
    } else if (state === 'busy') {
      busy.push(port);
    }
  }
  const first = free[0];
  if (first !== undefined) {
    return {
      id: 'tunnel-port',
      label: 'Tunnel port',
      status: 'info',
      detail: `Port ${first} is free for the reverse tunnel.`,
    };
  }
  if (busy.length > 0) {
    return {
      id: 'tunnel-port',
      label: 'Tunnel port',
      status: 'fail',
      detail: `No port in ${TUNNEL_PORT_START}-${TUNNEL_PORT_END} is free for the reverse tunnel.`,
    };
  }
  return {
    id: 'tunnel-port',
    label: 'Tunnel port',
    status: 'info',
    detail: `Tunnel port availability in ${TUNNEL_PORT_START}-${TUNNEL_PORT_END} was not reported.`,
  };
}

function normalizeOs(os: string): 'linux' | 'darwin' | null {
  const value = os.toLowerCase();
  if (value === 'linux' || value === 'darwin') {
    return value;
  }
  return null;
}

function normalizeArch(arch: string): 'x64' | 'arm64' | null {
  const value = arch.toLowerCase();
  if (value === 'x86_64' || value === 'amd64' || value === 'x64') {
    return 'x64';
  }
  if (value === 'aarch64' || value === 'arm64') {
    return 'arm64';
  }
  return null;
}
