import { MAX_SHELL_TIMEOUT_MS } from '../../adapters/actions/constants.ts';
import type { JsonSchema } from '../../domain/json-schema.ts';
import { TOOL_TARGET_SCHEMA } from './terminal-targets.ts';

export interface ShellContractInput {
  effectiveDefaultTimeout: number;
  hasJobs: boolean;
  reportsJobExit: boolean;
}

function handoffText(hasJobs: boolean): string {
  return hasJobs
    ? 'When a blocking command exceeds its timeout it is moved to a background job (not killed) and returns a handoff with jobId.'
    : 'When a blocking command exceeds its timeout it is killed.';
}

export function shellDescription(input: ShellContractInput): string {
  const backgroundReport = input.reportsJobExit
    ? ' A command left running in the background (run_in_background, block_until_ms: 0, or a timeout handoff) reports its exit into this thread as a message, so end the turn instead of waiting for it.'
    : '';
  return (
    'Run a shell command with cwd fixed to the thread workdir. ' +
    'Pipes mode runs bash when installed, POSIX sh otherwise, and sources no login rc files. ' +
    `Blocking calls wait up to timeout_ms (default ${input.effectiveDefaultTimeout} ms, clamped to ${MAX_SHELL_TIMEOUT_MS} ms); ${handoffText(input.hasJobs)} ` +
    'Commands are gated by the shell security rules before running. ' +
    'Large output may be truncated by the tool-output budget; when it is, the full text is saved to the path named in the result. ' +
    'Prefer dedicated file tools (read_file, edit_file, grep, glob) over shell commands when available.' +
    backgroundReport
  );
}

export function shellInputSchema(input: ShellContractInput): JsonSchema {
  return {
    type: 'object',
    properties: {
      command: { type: 'string', description: 'Shell command line to run.' },
      timeout_ms: {
        type: 'integer',
        minimum: 1,
        description:
          `Max wait in ms for a blocking command (default ${input.effectiveDefaultTimeout}, clamped to ${MAX_SHELL_TIMEOUT_MS}). ` +
          handoffText(input.hasJobs) +
          ' Applies only when run_in_background is not true and block_until_ms is not set.',
      },
      run_in_background: {
        type: 'boolean',
        description:
          'Start the command as a background job and return { jobId, mode, status, title } immediately instead of waiting; inspect it with terminal_read / terminal_list and stop it with terminal_kill.',
      },
      block_until_ms: {
        type: 'integer',
        minimum: 0,
        description:
          'Start the command as a background job and wait up to this many ms for it to exit before returning; 0 returns immediately (same as run_in_background: true). On timeout returns status "running", outputSoFar and jobId while the job keeps running. timeout_ms is ignored when this is set.',
      },
      open_in_terminal: {
        type: 'boolean',
        description:
          'Run the command in a PTY terminal session as a login shell (sources login rc files, unlike pipes mode). The session appears in the user sidebar, is shared with the user, and can be read or written with terminal_read / terminal_write. Not supported with a container target.',
      },
      target: {
        ...TOOL_TARGET_SCHEMA,
        description:
          'Where to run the command; omit or kind "host" for the local machine, kind "ssh" for a remote host (host required), or kind "container" for a Docker container (containerId required).',
      },
    },
    required: ['command'],
  };
}
