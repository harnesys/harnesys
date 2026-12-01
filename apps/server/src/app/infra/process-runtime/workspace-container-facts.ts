import type { RuntimePromptContainerPeer } from 'harnesys';

interface InspectNetworkEntry {
  IPAddress?: string;
}

interface InspectRecord {
  Id?: string;
  Name?: string;
  Config?: { Image?: string } | null;
  NetworkSettings?: { Networks?: Record<string, InspectNetworkEntry> | null } | null;
}

interface NetworkContainerRecord {
  Name?: string;
  IPv4Address?: string;
  Aliases?: string[] | null;
}

interface NetworkRecord {
  Containers?: Record<string, NetworkContainerRecord> | null;
}

export interface ParsedContainerInspect {
  id: string;
  name: string;
  image: string | null;
  networkName: string | null;
  networkAddress: string | null;
}

export function parseContainerInspect(json: string): ParsedContainerInspect | null {
  const record = firstRecord<InspectRecord>(json);
  if (record === null || record.Id === undefined || record.Id === '') {
    return null;
  }
  const [networkName, networkEntry] =
    Object.entries(record.NetworkSettings?.Networks ?? {})[0] ?? [];
  return {
    id: record.Id,
    name: trimContainerName(record.Name ?? record.Id.slice(0, 12)),
    image:
      record.Config?.Image === undefined || record.Config.Image === '' ? null : record.Config.Image,
    networkName: networkName ?? null,
    networkAddress: addressOf(networkEntry?.IPAddress),
  };
}

export function parseNetworkPeers(
  json: string,
  selfId: string,
): RuntimePromptContainerPeer[] | null {
  const record = firstRecord<NetworkRecord>(json);
  if (record === null) {
    return null;
  }
  const self = selfId.slice(0, 12);
  const peers: RuntimePromptContainerPeer[] = [];
  for (const [id, container] of Object.entries(record.Containers ?? {})) {
    if (id === selfId || id.startsWith(self)) {
      continue;
    }
    const name = trimContainerName(container.Name ?? id.slice(0, 12));
    const aliases = (container.Aliases ?? []).filter((alias) => alias !== name && alias !== id);
    peers.push({ name, aliases, address: addressOf(container.IPv4Address) });
  }
  return peers.sort((left, right) => left.name.localeCompare(right.name));
}

function firstRecord<T>(json: string): T | null {
  try {
    const parsed: unknown = JSON.parse(json);
    const record = Array.isArray(parsed) ? parsed[0] : parsed;
    return typeof record === 'object' && record !== null ? (record as T) : null;
  } catch {
    return null;
  }
}

function trimContainerName(name: string): string {
  return name.replace(/^\/+/, '');
}

function addressOf(raw: string | undefined): string | null {
  const address = raw?.split('/')[0]?.trim();
  return address === undefined || address === '' ? null : address;
}
