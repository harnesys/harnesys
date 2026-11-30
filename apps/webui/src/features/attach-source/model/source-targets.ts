import type { FleetNode, HostView } from '@harnesys/contracts';
import type { AddSourceFieldsOutput } from './add-source-fields';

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
): HostOption[] {
  const options: HostOption[] = [{ value: THIS_MACHINE_TARGET, label: 'This machine' }];
  for (const node of nodes) {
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

export function targetValueFor(
  hostId: string,
  connectionId: string,
  options: readonly HostOption[],
): string {
  if (connectionId) {
    const linked = options.find((option) => option.connectionId === connectionId && option.hostId);
    if (linked) {
      return linked.value;
    }
    const ssh = options.find((option) => option.connectionId === connectionId);
    return ssh?.value ?? `${SSH_TARGET_PREFIX}${connectionId}`;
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
      connectionId: option.hostId ? '' : (option.connectionId ?? ''),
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

export function routeForValue(
  value: string,
  hostId: string,
  connectionId: string,
  options: readonly HostOption[],
): SourceRoute {
  const selected = options.find((option) => option.value === value);
  if (!selected) {
    return { hostId, connectionId };
  }
  if (selected.hostId) {
    return { hostId: selected.hostId, connectionId: '' };
  }
  return { hostId: '', connectionId: selected.connectionId ?? '' };
}

export function withRoute(
  values: AddSourceFieldsOutput,
  route: SourceRoute,
): AddSourceFieldsOutput {
  return {
    ...values,
    hostId: route.hostId,
    connectionId: route.connectionId,
  };
}
