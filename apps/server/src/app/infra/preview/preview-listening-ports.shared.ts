import type { PreviewListeningPort } from '@harnesys/contracts';

export interface ProcessNode {
  pid: number;
  ppid: number;
  command: string | null;
}

export async function runCommand(command: readonly string[]): Promise<string | null> {
  try {
    const proc = Bun.spawn([...command], { stdout: 'pipe', stderr: 'ignore' });
    const [stdout] = await Promise.all([new Response(proc.stdout).text(), proc.exited]);
    return stdout;
  } catch {
    return null;
  }
}

export function collectDescendants(
  nodes: readonly ProcessNode[],
  rootPid: number,
): { pids: Set<number>; commands: Map<number, string> } {
  const children = new Map<number, ProcessNode[]>();
  const commands = new Map<number, string>();
  for (const node of nodes) {
    if (node.command) {
      commands.set(node.pid, node.command);
    }
    const siblings = children.get(node.ppid);
    if (siblings) {
      siblings.push(node);
    } else {
      children.set(node.ppid, [node]);
    }
  }
  const pids = new Set<number>();
  const queue = [...(children.get(rootPid) ?? [])];
  while (queue.length > 0) {
    const node = queue.shift();
    if (!node || pids.has(node.pid)) {
      continue;
    }
    pids.add(node.pid);
    queue.push(...(children.get(node.pid) ?? []));
  }
  return { pids, commands };
}

export function finalizeListeningPorts(
  candidates: readonly PreviewListeningPort[],
  excludedPort: number,
): PreviewListeningPort[] {
  const byPort = new Map<number, PreviewListeningPort>();
  const sorted = [...candidates].sort((a, b) => a.port - b.port || (a.pid ?? 0) - (b.pid ?? 0));
  for (const candidate of sorted) {
    if (
      candidate.port <= 0 ||
      candidate.port > 65535 ||
      candidate.port === excludedPort ||
      byPort.has(candidate.port)
    ) {
      continue;
    }
    byPort.set(candidate.port, candidate);
  }
  return [...byPort.values()];
}

export function parsePort(raw: string): number | null {
  const trimmed = raw.trim();
  const colon = trimmed.lastIndexOf(':');
  if (colon < 0) {
    return null;
  }
  const value = trimmed.slice(colon + 1);
  if (!/^\d+$/.test(value)) {
    return null;
  }
  const port = Number.parseInt(value, 10);
  return port >= 1 && port <= 65535 ? port : null;
}
