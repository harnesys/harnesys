import { compileUntil } from '../../application/process-jobs/read-until.ts';
import type { ProcessJobOrigin, ProcessJobStatus } from '../../domain/process-job.ts';
import type { ToolContext } from '../../ports/tools.ts';
import { clipTerminalReadOutput } from './shell-output.ts';
import { withTerminalListPoll, withTerminalReadPoll } from './terminal-poll.ts';
import { readSessionOutput } from './terminal-session-io.ts';
import { describeTarget, resolveScopedJob, type TerminalSessionPorts } from './terminal-targets.ts';

export const READ_TIMEOUT_MAX_MS = 30000;
export interface TerminalTargetFields {
  session?: unknown;
  sessionId?: unknown;
  jobId?: unknown;
}
export interface TerminalWriteInput extends TerminalTargetFields {
  data?: unknown;
}
export interface TerminalReadInput extends TerminalTargetFields {
  since?: number;
  until?: string;
  timeout_ms?: number;
}
export interface TerminalWriteResult {
  sessionId: string;
  ok: boolean;
  status?: ProcessJobStatus;
  error?: string;
}
export interface TerminalReadResult {
  sessionId: string;
  status: ProcessJobStatus | 'missing';
  exitCode: number | null;
  output: string;
  since: number;
  nextSince: number;
  truncated: boolean;
  matched?: boolean;
  error?: string;
}
export interface TerminalKillResult {
  sessionId: string;
  status: ProcessJobStatus | 'missing';
  ok: boolean;
  error?: string;
}
export interface TerminalListItem {
  sessionId: string;
  name?: string;
  title: string;
  status: ProcessJobStatus;
  mode: string;
  origin: ProcessJobOrigin;
  target: string;
  createdAt: string;
}
export interface TerminalListResult {
  sessions: TerminalListItem[];
}
function jobs(ports: TerminalSessionPorts) {
  return ports.jobs;
}
function resolveJob(ports: TerminalSessionPorts, ref: string) {
  return resolveScopedJob(ports, ref);
}
export function terminalSessionRef(input: TerminalTargetFields | undefined): string | undefined {
  if (input === undefined) {
    return undefined;
  }
  for (const value of [input.session, input.sessionId, input.jobId]) {
    if (typeof value === 'string') {
      return value;
    }
  }
  return undefined;
}
export function runTerminalWrite(
  ports: TerminalSessionPorts,
  input: TerminalWriteInput,
  ctx: ToolContext,
): TerminalWriteResult {
  const ref = terminalSessionRef(input);
  if (ref === undefined) {
    return {
      sessionId: '',
      ok: false,
      error:
        'terminal action "write" requires session (a session name or id from terminal action "list"); retry with session and data.',
    };
  }
  if (typeof input.data !== 'string') {
    return {
      sessionId: ref,
      ok: false,
      error:
        'terminal action "write" requires data (string) to write to stdin; retry with session and the raw data to send.',
    };
  }
  const record = resolveJob(ports, ref);
  if (record === null) {
    return {
      sessionId: ref,
      ok: false,
      error: `unknown session: ${ref}`,
    };
  }
  const ok = jobs(ports).write(record.id, input.data);
  if (ok) {
    ctx.pollGuard?.reset('terminal', record.id);
  }
  return {
    sessionId: record.id,
    ok,
    ...(ok ? {} : { status: record.status }),
  };
}
export async function runTerminalRead(
  ports: TerminalSessionPorts,
  input: TerminalReadInput,
  ctx: ToolContext,
): Promise<TerminalReadResult> {
  const ref = terminalSessionRef(input);
  if (ref === undefined) {
    return {
      sessionId: '',
      status: 'missing',
      exitCode: null,
      output: '',
      since: 0,
      nextSince: 0,
      truncated: false,
      error:
        'terminal action "read" requires session (a session name or id from terminal action "list"); retry with session.',
    };
  }
  const record = resolveJob(ports, ref);
  if (record === null) {
    return {
      sessionId: ref,
      status: 'missing',
      exitCode: null,
      output: '',
      since: 0,
      nextSince: 0,
      truncated: false,
      error: `unknown session: ${ref}`,
    };
  }
  const since = Math.max(0, input.since ?? 0);
  const timeoutMs = Math.min(Math.max(0, input.timeout_ms ?? 0), READ_TIMEOUT_MAX_MS);
  const untilRe = input.until === undefined ? compileUntil('') : compileUntil(input.until);
  if (input.until !== undefined && untilRe === null) {
    return {
      sessionId: record.id,
      status: record.status,
      exitCode: record.exitCode,
      output: '',
      since,
      nextSince: since,
      truncated: false,
      error: `invalid until pattern: ${input.until}`,
    };
  }
  const state = await readSessionOutput(jobs(ports), record, since, untilRe, timeoutMs);
  if (state === null) {
    return {
      sessionId: record.id,
      status: 'missing',
      exitCode: null,
      output: '',
      since,
      nextSince: since,
      truncated: false,
    };
  }
  const clipped = clipTerminalReadOutput(state.read.text, since, ctx, record.outputFile);
  return withTerminalReadPoll({
    sessionId: record.id,
    status: state.status,
    exitCode: state.exitCode,
    output: clipped.output,
    since,
    nextSince: state.read.nextSince,
    truncated: state.read.truncated || clipped.clipped,
    ...(state.matched === undefined ? {} : { matched: state.matched }),
  });
}
export function runTerminalKill(
  ports: TerminalSessionPorts,
  input: TerminalTargetFields,
): TerminalKillResult {
  const ref = terminalSessionRef(input);
  if (ref === undefined) {
    return {
      sessionId: '',
      status: 'missing',
      ok: false,
      error:
        'terminal action "kill" requires session (a session name or id from terminal action "list"); retry with session.',
    };
  }
  const record = resolveJob(ports, ref);
  if (record === null) {
    return { sessionId: ref, status: 'missing', ok: false };
  }
  const ok = jobs(ports).kill(record.id);
  return {
    sessionId: record.id,
    status: jobs(ports).get(record.id)?.status ?? record.status,
    ok,
  };
}
export function runTerminalList(ports: TerminalSessionPorts): TerminalListResult {
  const orgId = ports.resolveOrgId?.();
  const records = jobs(ports).list({ ...(orgId === undefined ? {} : { orgId }) });
  const items: TerminalListItem[] = records.map((record) => ({
    sessionId: record.id,
    ...(record.name === undefined ? {} : { name: record.name }),
    title: record.title,
    status: record.status,
    mode: record.mode,
    origin: record.origin ?? 'user',
    target: describeTarget(record.target),
    createdAt: record.createdAt,
  }));
  return withTerminalListPoll({ sessions: items }, records);
}
