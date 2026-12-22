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
    ? 'on timeout it moves to a background job (not killed) and returns jobId plus outputFile.'
    : 'on timeout it is killed.';
}

export function shellDescription(input: ShellContractInput): string {
  const backgroundReport = input.reportsJobExit
    ? ' Background jobs report their exit, with an output tail, into this thread: continue independent work or end the turn instead of polling. Stopping a job with action kill does not send an exit report.'
    : '';
  const jobResults = input.hasJobs
    ? ' background {jobId, mode, status, title, outputFile}; timeout handoff {kind:"handoff", jobId, mode, status:"running", outputFile, hint}; kill {jobId, status, ok, error?}; write {jobId, ok, status, error?}.'
    : '';
  const output = input.hasJobs
    ? ' Output streams as plain text to outputFile (stdout and stderr both appended as received; relative ordering between the two streams is not guaranteed), capped at 64 MiB. Inline stdout/stderr are separate previews sharing one tool-output budget (default 30000 characters total across both streams, counted on the serialized tool result and configurable per agent); each preview keeps head and tail. When clipped, a blocking result sets truncated:true and includes outputFile, and the marker names the file; read the rest with normal shell commands such as tail or sed. Blocking output within budget returns inline and omits outputFile; background and handoff results always include outputFile. PTY output is merged into stdout, includes terminal echo of input and CRLF line endings (\r\n), and the PTY uses the login shell on Unix (startup may be slower while it loads login rc files). run_in_background returns immediately and outputFile is readable while the job runs.'
    : ' Blocking output is returned as separate stdout/stderr previews sharing one tool-output budget.';
  return (
    'Run a shell command, or control a background job with job_id + action ("kill" | "write"; "write" needs data). Provide exactly one of command or job_id + action. ' +
    "Each call starts a fresh non-interactive shell in cwd set to the run directory: cd, exports, aliases and functions do not persist between calls. exitCode is the shell's exit status for the line (the last command run); there is no set -e by default: chain steps with && (or start the command with set -e) so a failed step stops the chain; a bare ; continues after failures, and anything after it (such as ; echo $?) becomes the last command and therefore exitCode. " +
    "Unix-like commands use the shell in SHELL from the run environment (the organization Toolchain Shell, for example bash or zsh), falling back to bash from PATH when SHELL is unset; check $0 and its version before using shell-specific syntax because bash 3/4/5 and zsh differ. Windows uses PowerShell (pwsh when available, else powershell.exe). Non-interactive calls load no login rc files or user aliases/functions; only the shell's own built-in aliases remain. " +
    'open_in_terminal runs in a PTY: on Unix a login shell (sources login rc files), on Windows the platform shell, on SSH ssh -tt with remote /bin/sh -c. It appears in the user sidebar, is shared with the user, and is not supported for containers. ' +
    'Targets: omit or kind "host" runs locally; kind "ssh" runs /bin/sh -c on the remote host in its default directory (local cwd/PATH/SHELL are not forwarded); kind "container" runs /bin/sh -c inside the container with cwd set to the run directory and the container environment. ' +
    `Blocking calls wait timeout_ms (default ${input.effectiveDefaultTimeout} ms, max ${MAX_SHELL_TIMEOUT_MS}; ignored for background jobs and job actions); ${handoffText(input.hasJobs)} ` +
    `Results: blocking {exitCode, stdout, stderr, durationMs, truncated?, outputFile?};${jobResults}` +
    output +
    ' Limit output inside commands (for example ... | tail -n 100) to save calls and tokens. Commands are gated by the shell security rules but not path-restricted: stay inside allowed workspace paths and never use the shell to bypass a file-tool denial.' +
    backgroundReport
  );
}

export function shellInputSchema(input: ShellContractInput): JsonSchema {
  return {
    type: 'object',
    properties: {
      command: {
        type: 'string',
        description: 'Shell command line to run. Provide command or job_id + action, not both.',
      },
      job_id: {
        type: 'string',
        description:
          'Background job id returned by an earlier call; requires action. Only jobs of this organization are visible.',
      },
      action: {
        type: 'string',
        enum: [...SHELL_JOB_ACTIONS],
        description:
          'With job_id: "kill" stops the job (a finished job returns ok:false with its current status); "write" sends data to its stdin (or PTY). Required with job_id.',
      },
      data: {
        type: 'string',
        description:
          'For action "write": raw data written to the job stdin (in a PTY, 0x03 = Ctrl+C and 0x04 = EOF).',
      },
      timeout_ms: {
        type: 'integer',
        minimum: 1,
        description:
          `Max wait in ms for a blocking command (default ${input.effectiveDefaultTimeout}, clamped to ${MAX_SHELL_TIMEOUT_MS}). ` +
          handoffText(input.hasJobs) +
          ' Ignored for background jobs and job actions.',
      },
      run_in_background: {
        type: 'boolean',
        description:
          'Start the command as a background job and return { jobId, mode, status, title, outputFile } immediately. Full output streams to outputFile and is readable while running; timeout_ms does not apply. For an interactive PTY use open_in_terminal + run_in_background, then action write/kill.',
      },
      open_in_terminal: {
        type: 'boolean',
        description:
          'Run the command in a PTY (login shell on Unix that sources login rc files, or the platform shell on Windows). The session appears in the user sidebar, is shared with the user, and supports job_id actions write/kill. Not supported with a container target.',
      },
      target: {
        ...TOOL_TARGET_SCHEMA,
        description:
          'Where to run the command; omit or kind "host" for the local machine, kind "ssh" for a remote host (host required), or kind "container" for a Docker container (containerId required).',
      },
    },
  };
}
