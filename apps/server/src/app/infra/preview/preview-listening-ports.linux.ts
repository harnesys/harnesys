import { readdir, readFile, readlink } from 'node:fs/promises';
import type { PreviewListeningPort } from '@harnesys/contracts';
import {
  collectDescendants,
  finalizeListeningPorts,
  type ProcessNode,
} from './preview-listening-ports.shared.ts';

export async function listLinuxListeningPorts(
  rootPid: number,
  excludedPort: number,
): Promise<PreviewListeningPort[]> {
  const nodes = await readProcessNodes();
  const { pids, commands } = collectDescendants(nodes, rootPid);
  if (pids.size === 0) {
    return [];
  }
  const inodeToPort = await readListeningInodes();
  if (inodeToPort.size === 0) {
    return [];
  }
  const candidates: PreviewListeningPort[] = [];
  for (const pid of [...pids].sort((a, b) => a - b)) {
    const ports = await portsForPid(pid, inodeToPort);
    const command = commands.get(pid) ?? null;
    for (const port of ports) {
      candidates.push({ port, pid, command });
    }
  }
  return finalizeListeningPorts(candidates, excludedPort);
}

async function readProcessNodes(): Promise<ProcessNode[]> {
  let entries: string[];
  try {
    entries = await readdir('/proc');
  } catch {
    return [];
  }
  const numeric = entries.filter((entry) => /^\d+$/.test(entry));
  const nodes = await Promise.all(numeric.map(readProcessNode));
  return nodes.filter((node): node is ProcessNode => node !== null);
}

async function readProcessNode(pidText: string): Promise<ProcessNode | null> {
  const pid = Number.parseInt(pidText, 10);
  try {
    const status = await readFile(`/proc/${pid}/status`, 'utf8');
    const match = status.match(/^PPid:\s+(\d+)/m);
    const ppidText = match?.[1];
    if (!ppidText) {
      return null;
    }
    const ppid = Number.parseInt(ppidText, 10);
    let command: string | null = null;
    try {
      command = (await readFile(`/proc/${pid}/comm`, 'utf8')).trim() || null;
    } catch {
      command = null;
    }
    return { pid, ppid, command };
  } catch {
    return null;
  }
}

async function readListeningInodes(): Promise<Map<string, number>> {
  const result = new Map<string, number>();
  for (const path of ['/proc/net/tcp', '/proc/net/tcp6']) {
    let content: string;
    try {
      content = await readFile(path, 'utf8');
    } catch {
      continue;
    }
    for (const line of content.split('\n').slice(1)) {
      const fields = line.trim().split(/\s+/);
      if (fields.length < 10) {
        continue;
      }
      const local = fields[1];
      const state = fields[3];
      const inode = fields[9];
      if (!local || state !== '0A' || !inode || inode === '0') {
        continue;
      }
      const port = parseHexPort(local);
      if (port !== null) {
        result.set(inode, port);
      }
    }
  }
  return result;
}

function parseHexPort(local: string): number | null {
  const colon = local.lastIndexOf(':');
  if (colon < 0) {
    return null;
  }
  const port = Number.parseInt(local.slice(colon + 1), 16);
  return port >= 1 && port <= 65535 ? port : null;
}

async function portsForPid(pid: number, inodeToPort: Map<string, number>): Promise<number[]> {
  let fds: string[];
  try {
    fds = await readdir(`/proc/${pid}/fd`);
  } catch {
    return [];
  }
  const ports = new Set<number>();
  for (const fd of fds) {
    try {
      const target = await readlink(`/proc/${pid}/fd/${fd}`);
      if (!target.startsWith('socket:[') || !target.endsWith(']')) {
        continue;
      }
      const inode = target.slice('socket:['.length, -1);
      const port = inodeToPort.get(inode);
      if (port !== undefined) {
        ports.add(port);
      }
    } catch {}
  }
  return [...ports];
}
