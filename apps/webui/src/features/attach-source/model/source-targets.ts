import type { FleetNode, HostView } from '@harnesys/contracts';

const THIS_MACHINE_TARGET = 'this-machine';
const NODE_TARGET_PREFIX = 'node:';
const SSH_TARGET_PREFIX = 'ssh:';
const LINKED_TARGET_PREFIX = 'linked:';

export interface HostOption {
  value: string;
  label: string;
  hostId?: string;
  connectionId?: string;
}

export interface SourceRoute {
  hostId: string;
  connectionId: string;
}

export function buildHostOptions(
  nodes: readonly FleetNode[],
  hosts: readonly HostView[],
  selfNodeId?: string | null,
): HostOption[] {
  const options: HostOption[] = [
    {
      value: THIS_MACHINE_TARGET,
      label: 'This machine',
      ...(selfNodeId ? { hostId: selfNodeId } : {}),
    },
  ];
  for (const node of nodes) {
    if (selfNodeId && node.id === selfNodeId) {
      continue;
    }
    options.push({
      value: `${NODE_TARGET_PREFIX}${node.id}`,
      label: node.name,
      hostId: node.id,
    });
  }
  for (const host of hosts) {
    if (host.kind !== 'ssh' || host.connection === undefined) {
      continue;
    }
    const connectionId = host.connection.id;
    if (host.node !== undefined) {
      options.push({
        value: `${LINKED_TARGET_PREFIX}${connectionId}:${host.node.id}`,
        label: `${host.name} (fleet node)`,
        hostId: host.node.id,
        connectionId,
      });
    } else {
      options.push({
        value: `${SSH_TARGET_PREFIX}${connectionId}`,
        label: `${host.name} (SSH)`,
        connectionId,
      });
    }
  }
  return options;
}

export function hostOptionsForMode(
  options: readonly HostOption[],
  mode: 'folder' | 'clone' | 'local',
): HostOption[] {
  if (mode === 'local') {
    return options.filter((option) => option.value === THIS_MACHINE_TARGET);
  }
  if (mode === 'clone') {
    return options.filter((option) => !option.connectionId);
  }
  return [...options];
}

export function targetValueFor(
  hostId: string,
  connectionId: string,
  options: readonly HostOption[],
): string {
  if (connectionId) {
    const linked = options.find(
      (option) => option.connectionId === connectionId && option.hostId === hostId,
    );
    if (linked) {
      return linked.value;
    }
    const ssh = options.find((option) => option.connectionId === connectionId);
    if (ssh) {
      return ssh.value;
    }
    return hostId
      ? `${LINKED_TARGET_PREFIX}${connectionId}:${hostId}`
      : `${SSH_TARGET_PREFIX}${connectionId}`;
  }
  if (hostId) {
    const node =
      options.find(
        (option) => option.hostId === hostId && option.value.startsWith(NODE_TARGET_PREFIX),
      ) ?? options.find((option) => option.hostId === hostId);
    return node?.value ?? `${NODE_TARGET_PREFIX}${hostId}`;
  }
  return THIS_MACHINE_TARGET;
}

export function selectionFor(value: string, options: readonly HostOption[]): SourceRoute {
  const option = options.find((item) => item.value === value);
  if (option) {
    return {
      hostId: option.hostId ?? '',
      connectionId: option.connectionId ?? '',
    };
  }
  if (value.startsWith(NODE_TARGET_PREFIX)) {
    return { hostId: value.slice(NODE_TARGET_PREFIX.length), connectionId: '' };
  }
  if (value.startsWith(SSH_TARGET_PREFIX)) {
    return { hostId: '', connectionId: value.slice(SSH_TARGET_PREFIX.length) };
  }
  return { hostId: '', connectionId: '' };
}
