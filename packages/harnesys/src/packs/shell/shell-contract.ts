import { MAX_SHELL_TIMEOUT_MS } from '../../adapters/actions/constants.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { SHELL_JOB_ACTIONS } from './shell-jobs.ts';
import { TOOL_TARGET_SCHEMA } from './terminal-targets.ts';

export interface ShellContractInput {
  effectiveDefaultTimeout: number;
  hasJobs: boolean;
  reportsJobExit: boolean;
}

function handoffText(hasJobs: boolean): string {
  return hasJobs
    ? 'on timeout it moves to a background job (not killed), returning jobId + outputFile.'
    : 'on timeout it is killed.';
}

export function shellDescription(input: ShellContractInput): string {
  const backgroundReport = input.reportsJobExit
    ? ' Background jobs report exit with an output tail into this thread: continue independent work or end the turn instead of polling; action kill sends no exit report.'
    : '';
  const jobResults = input.hasJobs
    ? ' background {jobId, mode, status, title, outputFile}; timeout handoff {kind:"handoff", jobId, mode, status:"running", outputFile, hint}; kill {jobId, status, ok, error?}; write {jobId, ok, status, error?}.'
    : '';
  const output = input.hasJobs
    ? ' Output streams as plain text to outputFile (64 MiB cap); inline stdout/stderr previews share one tool-output budget (default 30000 chars of serialized result, per-agent configurable), head/tail kept. Clipping sets truncated:true and names outputFile in marker/result (read more via shell: tail/sed). Blocking output within budget omits outputFile; background/handoff always include it. PTY merges output into stdout (input echo, CRLF); run_in_background returns immediately and outputFile is readable while running.'
    : ' Blocking output returns separate stdout/stderr previews sharing one tool-output budget.';
  return (
    'Run a shell command in a fresh non-interactive shell in the run cwd, or control a background job with job_id + action ("kill" | "write"; "write" needs data). Provide exactly one of command or job_id + action. ' +
    'Commands run in cwd (<cwd> note): no `cd <dir>` or absolute prefix. ' +
    "Each call starts fresh (cd/exports/aliases/functions do not persist). exitCode is the last command's status; no set -e by default (use && or start with set -e); a trailing ; command becomes exitCode. " +
    'Unix uses SHELL (organization Toolchain Shell, e.g. bash/zsh; fallback bash from PATH; check $0/version); Windows uses PowerShell (pwsh, else powershell.exe). Non-interactive calls load no login rc or user aliases/functions. ' +
    'open_in_terminal runs a PTY login shell (sources login rc files) shared in the user sidebar; not for containers. ' +
    'Targets: omit/host = local; ssh = /bin/sh -c in remote default dir (local cwd/PATH/SHELL not forwarded); container = /bin/sh -c with run cwd and container env. ' +
    `Blocking calls wait timeout_ms (default ${input.effectiveDefaultTimeout} ms, max ${MAX_SHELL_TIMEOUT_MS}; ignored for background/job actions); ${handoffText(input.hasJobs)} ` +
    `Results: blocking {exitCode, stdout, stderr, durationMs, truncated?, outputFile?};${jobResults}` +
    output +
    ' Limit output inside commands (tail -n 100) to save calls/tokens. Commands are gated by shell security rules but not path-restricted: stay inside allowed workspace paths and never use the shell to bypass a file-tool denial. Details: harnesys-system skill references/shell.md.' +
    backgroundReport
  );
}

export function shellInputSchema(input: ShellContractInput): JsonSchema {
  return {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description:
          'Shell command line. Runs in the current working directory (see the `<cwd>` note): no `cd` or absolute path prefix needed. Provide command or job_id + action, not both.',
      },
      job_id: {
        type: 'string',
        description:
          "Background job id; requires action. Only this organization's jobs are visible.",
      },
      action: {
        type: 'string',
        enum: [...SHELL_JOB_ACTIONS],
        description:
          'With job_id: "kill" stops the job (finished returns ok:false + status); "write" sends data to stdin/PTY; required with job_id.',
      },
      data: {
        type: 'string',
        description: 'For "write": raw stdin data (PTY: 0x03 = Ctrl+C, 0x04 = EOF).',
      },
      timeout_ms: {
        type: 'integer',
        minimum: 1,
        description:
          `Max blocking wait in ms (default ${input.effectiveDefaultTimeout}, max ${MAX_SHELL_TIMEOUT_MS}). ` +
          `${handoffText(input.hasJobs)} Ignored for background/job actions.`,
      },
      run_in_background: {
        type: 'boolean',
        description:
          'Start as a background job; returns {jobId, mode, status, title, outputFile} immediately, readable while running. timeout_ms does not apply. For interactive PTY combine with open_in_terminal, then write/kill.',
      },
      open_in_terminal: {
        type: 'boolean',
        description:
          'Run in a PTY: login shell on Unix (sources login rc files) or platform shell on Windows; shared sidebar session; supports job_id write/kill. Not for containers.',
      },
      target: {
        ...TOOL_TARGET_SCHEMA,
        description: 'Where to run; omit or kind "host" = local.',
      },
    },
  };
}
