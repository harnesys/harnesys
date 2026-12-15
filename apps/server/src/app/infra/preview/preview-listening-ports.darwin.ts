import type { PreviewListeningPort } from '@harnesys/contracts';
import {
  collectDescendants,
  finalizeListeningPorts,
  parsePort,
  runCommand,
} from './preview-listening-ports.shared.ts';

export async function listDarwinListeningPorts(
  rootPid: number,
  excludedPort: number,
): Promise<PreviewListeningPort[]> {
  const output = await runCommand(['ps', '-axo', 'pid=,ppid=,comm=']);
  if (output === null) {
    return [];
  }
  const nodes = parsePsOutput(output);
  const { pids, commands } = collectDescendants(nodes, rootPid);
  if (pids.size === 0) {
    return [];
  }
  const lsof = await runCommand(['lsof', '-nP', '-iTCP', '-sTCP:LISTEN', '-F', 'pcn']);
  if (lsof === null) {
    return [];
  }
  return finalizeListeningPorts(parseLsofOutput(lsof, pids, commands), excludedPort);
}

function parsePsOutput(output: string): Array<{
  pid: number;
  ppid: number;
  command: string | null;
}> {
  const nodes: Array<{ pid: number; ppid: number; command: string | null }> = [];
  for (const raw of output.split('\n')) {
    const match = raw.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    if (!match) {
      continue;
    }
    nodes.push({
      pid: Number.parseInt(match[1] ?? '', 10),
      ppid: Number.parseInt(match[2] ?? '', 10),
      command: (match[3] ?? '').trim() || null,
    });
  }
  return nodes;
}

function parseLsofOutput(
  output: string,
  pids: Set<number>,
  commands: Map<number, string>,
): PreviewListeningPort[] {
  const candidates: PreviewListeningPort[] = [];
  let currentPid: number | null = null;
  let currentCommand: string | null = null;
  for (const line of output.split('\n')) {
    if (line.startsWith('p')) {
      const parsed = Number.parseInt(line.slice(1), 10);
      currentPid = Number.isInteger(parsed) ? parsed : null;
      currentCommand = null;
      continue;
    }
    if (line.startsWith('c')) {
      currentCommand = line.slice(1).trim() || null;
      continue;
    }
    if (!line.startsWith('n') || currentPid === null || !pids.has(currentPid)) {
      continue;
    }
    const port = parsePort(line.slice(1));
    if (port === null) {
      continue;
    }
    candidates.push({
      port,
      pid: currentPid,
      command: commands.get(currentPid) ?? currentCommand,
    });
  }
  return candidates;
}
