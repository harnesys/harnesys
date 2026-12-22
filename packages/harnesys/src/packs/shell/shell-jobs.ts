import type { ProcessJobRegistry, ProcessJobStatus } from '../../domain/process-job.ts';
import { resolveScopedJob } from './terminal-targets.ts';

export const SHELL_JOB_ACTIONS = ['kill', 'write'] as const;
export type ShellJobAction = (typeof SHELL_JOB_ACTIONS)[number];

export interface ShellJobPorts {
  jobs?: ProcessJobRegistry;
  resolveOrgId?: () => string | undefined;
}

export interface ShellJobInput {
  job_id: string;
  action: ShellJobAction;
  data?: string;
}

export interface ShellJobKillResult {
  jobId: string;
  status: ProcessJobStatus | 'missing';
  ok: boolean;
  error?: string;
}

export interface ShellJobWriteResult {
  jobId: string;
  ok: boolean;
  status?: ProcessJobStatus;
  error?: string;
}

export interface ShellJobErrorResult {
  jobId: string;
  error: string;
}

export type ShellJobResult = ShellJobKillResult | ShellJobWriteResult | ShellJobErrorResult;

export function runShellJobAction(input: ShellJobInput, ports: ShellJobPorts): ShellJobResult {
  const jobs = ports.jobs;
  if (jobs === undefined) {
    return { jobId: input.job_id, error: 'background jobs are unavailable in this runtime' };
  }
  const record = resolveScopedJob(ports, input.job_id);
  if (record === null) {
    return {
      jobId: input.job_id,
      status: 'missing',
      ok: false,
      error: `unknown job: ${input.job_id}`,
    };
  }
  if (input.action === 'kill') {
    const ok = jobs.kill(record.id);
    const current = jobs.get(record.id);
    return {
      jobId: record.id,
      status: current?.status ?? record.status,
      ok,
      ...(ok || record.status !== 'running' ? {} : { error: 'failed to stop job' }),
    };
  }
  return writeJobStdin(jobs, record, input);
}

function writeJobStdin(
  jobs: ProcessJobRegistry,
  record: { id: string; status: ProcessJobStatus },
  input: ShellJobInput,
): ShellJobWriteResult {
  if (input.data === undefined) {
    return {
      jobId: record.id,
      ok: false,
      status: record.status,
      error: 'action "write" requires data',
    };
  }
  if (record.status !== 'running') {
    return {
      jobId: record.id,
      ok: false,
      status: record.status,
      error: 'job is not running',
    };
  }
  const ok = jobs.write(record.id, input.data);
  return {
    jobId: record.id,
    ok,
    status: record.status,
    ...(ok ? {} : { error: 'job stdin is not writable' }),
  };
}

export interface ShellCommandInput {
  command?: string;
  job_id?: string;
  action?: ShellJobAction;
  data?: string;
}

export function jobInputOf(parsed: ShellCommandInput): ShellJobInput | undefined {
  if (parsed.job_id === undefined) {
    return undefined;
  }
  if (parsed.command !== undefined) {
    throw new Error('provide either command or job_id, not both');
  }
  if (parsed.action === undefined) {
    throw new Error('job_id requires action "kill" or "write"');
  }
  if (!SHELL_JOB_ACTIONS.includes(parsed.action)) {
    throw new Error(
      `unknown shell job action: ${String(parsed.action)}; valid actions: ${SHELL_JOB_ACTIONS.join(', ')}`,
    );
  }
  return {
    job_id: parsed.job_id,
    action: parsed.action,
    ...(parsed.data === undefined ? {} : { data: parsed.data }),
  };
}

export function requireCommand(parsed: ShellCommandInput): string {
  if (parsed.action !== undefined) {
    throw new Error('action requires job_id');
  }
  if (typeof parsed.command !== 'string') {
    throw new Error('shell requires command to run, or job_id with action "kill" | "write"');
  }
  return parsed.command;
}

export function handoffHint(
  jobId: string,
  timeoutMs: number,
  reportsExit: boolean,
  outputFile: string | undefined,
): string {
  const report = reportsExit
    ? ' Its exit is reported into this thread.'
    : ' No automatic exit report is wired for this run.';
  const file = outputFile === undefined ? '' : ` Full output is streamed to ${outputFile}.`;
  return `Command still running after ${timeoutMs}ms timeout; moved to background job ${jobId}.${file}${report} Read the file with normal shell commands or stop the job with {"job_id":"${jobId}","action":"kill"}. Do not start a duplicate.`;
}
