import type {
  HostConnectionState,
  HostView,
  NodeConfigSync,
  NodeStatus,
} from '@harnesys/contracts';

export type NodeStatusKind = 'online' | 'draining' | 'offline';

export function nodeStatusKind(status: NodeStatus): NodeStatusKind {
  if (status === 'online') {
    return 'online';
  }
  if (status === 'draining') {
    return 'draining';
  }
  return 'offline';
}

export function nodeStatusLabel(kind: NodeStatusKind): string {
  if (kind === 'draining') {
    return 'Draining';
  }
  if (kind === 'online') {
    return 'Online';
  }
  return 'Offline';
}

export function nodeStatusTone(kind: NodeStatusKind): 'ok' | 'warn' | 'neutral' {
  if (kind === 'online') {
    return 'ok';
  }
  if (kind === 'draining') {
    return 'warn';
  }
  return 'neutral';
}

export function nodeDotTone(kind: NodeStatusKind): 'ok' | 'warn' | 'off' {
  if (kind === 'online') {
    return 'ok';
  }
  if (kind === 'draining') {
    return 'warn';
  }
  return 'off';
}

export function connectionStatusLabel(state: HostConnectionState): string {
  if (state === 'connected') {
    return 'Connected';
  }
  if (state === 'connecting') {
    return 'Connecting';
  }
  if (state === 'error') {
    return 'Error';
  }
  return 'Not connected';
}

export function connectionStatusTone(
  state: HostConnectionState,
): 'ok' | 'info' | 'danger' | 'idle' {
  if (state === 'connected') {
    return 'ok';
  }
  if (state === 'connecting') {
    return 'info';
  }
  if (state === 'error') {
    return 'danger';
  }
  return 'idle';
}

export function configSyncLabel(sync: NodeConfigSync | null | undefined): string {
  if (sync === 'ready') {
    return 'Ready';
  }
  if (sync === 'syncing') {
    return 'Syncing';
  }
  if (sync === 'stale') {
    return 'Stale';
  }
  if (sync === 'incompatible') {
    return 'Update required';
  }
  return 'Unknown';
}

export function hostUpdateAvailable(host: HostView): boolean {
  if (host.node?.sync === 'incompatible' || host.fleet === 'incompatible') {
    return true;
  }
  return Boolean(
    host.installedVersion && host.relayVersion && host.installedVersion !== host.relayVersion,
  );
}

export function fleetLine(host: HostView): string {
  if (host.fleet === 'provisioning') {
    return 'Provisioning';
  }
  if (host.fleet === 'incompatible') {
    return 'Incompatible version';
  }
  if (!host.node) {
    return 'Not a fleet node';
  }
  if (host.fleet === 'linked' && host.node.sync === 'incompatible') {
    return 'Incompatible version';
  }
  const status = nodeStatusLabel(nodeStatusKind(host.node.status));
  const runs =
    host.node.activeRuns > 0
      ? `${host.node.activeRuns} active ${host.node.activeRuns === 1 ? 'run' : 'runs'}`
      : 'idle';
  return `${status} · ${runs}`;
}

export function fleetTone(host: HostView): 'ok' | 'warn' | 'danger' | 'neutral' | 'info' {
  if (host.fleet === 'provisioning') {
    return 'info';
  }
  if (host.fleet === 'incompatible' || host.node?.sync === 'incompatible') {
    return 'danger';
  }
  if (!host.node) {
    return 'neutral';
  }
  return nodeStatusTone(nodeStatusKind(host.node.status));
}

export function formatBytes(value: number): string {
  if (value < 1024) {
    return `${value} B`;
  }
  const units = ['KB', 'MB', 'GB', 'TB'];
  let size = value;
  let unit = 0;
  while (size >= 1024 && unit < units.length - 1) {
    size /= 1024;
    unit += 1;
  }
  return `${size.toFixed(1)} ${units[unit]}`;
}

export function formatDisk(free: number | null | undefined): string | null {
  if (free == null) {
    return null;
  }
  return `${formatBytes(free)} free`;
}

export function summarizeHosts(hosts: HostView[]): { online: number; offline: number } {
  let online = 0;
  let offline = 0;
  for (const host of hosts) {
    if (host.kind === 'local') {
      continue;
    }
    if (host.node) {
      if (host.node.status === 'online') {
        online += 1;
      } else {
        offline += 1;
      }
      continue;
    }
    if (!host.connection) {
      continue;
    }
    if (host.connection.status.state === 'connected') {
      online += 1;
    } else {
      offline += 1;
    }
  }
  return { online, offline };
}
