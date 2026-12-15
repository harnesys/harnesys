import type { PreviewListeningPort } from '@harnesys/contracts';
import {
  collectDescendants,
  finalizeListeningPorts,
  parsePort,
  runCommand,
} from './preview-listening-ports.shared.ts';

interface WindowsProcessRecord {
  ProcessId?: unknown;
  ParentProcessId?: unknown;
  Name?: unknown;
}

export async function listWindowsListeningPorts(
  rootPid: number,
  excludedPort: number,
): Promise<PreviewListeningPort[]> {
  const script =
    'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,Name | ConvertTo-Json';
  const processOutput = await runCommand([
    'powershell.exe',
    '-NoProfile',
    '-NonInteractive',
    '-Command',
    script,
  ]);
  if (processOutput === null) {
    return [];
  }
  const nodes = parseWindowsProcesses(processOutput);
  const { pids, commands } = collectDescendants(nodes, rootPid);
  if (pids.size === 0) {
    return [];
  }
  const netstat = await runCommand(['netstat', '-ano', '-p', 'tcp']);
  if (netstat === null) {
    return [];
  }
  return finalizeListeningPorts(parseNetstatOutput(netstat, pids, commands), excludedPort);
}

function parseNetstatOutput(
  output: string,
  pids: Set<number>,
  commands: Map<number, string>,
): PreviewListeningPort[] {
  const candidates: PreviewListeningPort[] = [];
  for (const line of output.split('\n')) {
    const fields = line.trim().split(/\s+/);
    if (fields.length < 5 || fields[0]?.toUpperCase() !== 'TCP') {
      continue;
    }
    if (fields[3]?.toUpperCase() !== 'LISTENING') {
      continue;
    }
    const pid = Number.parseInt(fields[4] ?? '', 10);
    if (!Number.isInteger(pid) || !pids.has(pid)) {
      continue;
    }
    const port = parsePort(fields[1] ?? '');
    if (port === null) {
      continue;
    }
    candidates.push({ port, pid, command: commands.get(pid) ?? null });
  }
  return candidates;
}

function parseWindowsProcesses(output: string): Array<{
  pid: number;
  ppid: number;
  command: string | null;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(output.trim());
  } catch {
    return [];
  }
  const records: WindowsProcessRecord[] = Array.isArray(parsed)
    ? (parsed as WindowsProcessRecord[])
    : [parsed as WindowsProcessRecord];
  const result: Array<{ pid: number; ppid: number; command: string | null }> = [];
  for (const record of records) {
    const pid = typeof record.ProcessId === 'number' ? record.ProcessId : null;
    const ppid = typeof record.ParentProcessId === 'number' ? record.ParentProcessId : null;
    if (pid === null || ppid === null) {
      continue;
    }
    const command =
      typeof record.Name === 'string' && record.Name.trim() ? record.Name.trim() : null;
    result.push({ pid, ppid, command });
  }
  return result;
}
