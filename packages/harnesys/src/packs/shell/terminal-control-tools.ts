import { compileUntil } from '../../application/process-jobs/read-until.ts';
import type { ProcessJobOrigin, ProcessJobStatus } from '../../domain/process-job.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { tool } from '../../ports/tools.ts';
import { clipTerminalReadOutput } from './shell-output.ts';
import { withTerminalListPoll, withTerminalReadPoll } from './terminal-poll.ts';
import { readSessionOutput } from './terminal-session-io.ts';
import { describeTarget, resolveScopedJob, type TerminalSessionPorts } from './terminal-targets.ts';

export const READ_TIMEOUT_MAX_MS = 30000;
export interface TerminalWriteInput {
  session: string;
  data: string;
}
export interface TerminalReadInput {
  session: string;
  since?: number;
  until?: string;
  timeout_ms?: number;
}
export interface TerminalKillInput {
  session: string;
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
function jobs(ports: TerminalSessionPorts) {
  return ports.jobs;
}
function resolveJob(ports: TerminalSessionPorts, ref: string) {
  return resolveScopedJob(ports, ref);
}
export function terminalControlTools(ports: TerminalSessionPorts): ToolDefinition[] {
  return [
    tool('terminal_write', {
      group: 'core',
      description:
        'Write raw data to the stdin of a terminal session or background job (name or session id from the same organization) and return { sessionId, ok, status?, error? }. For a user-shared PTY the stdin is shared with the user — do not assume exclusive control and prefer explicit, well-formed input. In a PTY, 0x03 (Ctrl+C) interrupts the foreground process and 0x04 (Ctrl+D) signals EOF. Unknown or cross-org sessions return ok:false with an error; finished jobs are not writable.',
      operations: ['process'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          session: {
            type: 'string',
            description: 'Session name or id from the org terminal list.',
          },
          data: { type: 'string', description: 'Raw data to write to stdin.' },
        },
        required: ['session', 'data'],
      },
      execute(input, ctx) {
        const parsed = input as TerminalWriteInput;
        const record = resolveJob(ports, parsed.session);
        if (record === null) {
          return {
            sessionId: parsed.session,
            ok: false,
            error: `unknown session: ${parsed.session}`,
          };
        }
        const ok = jobs(ports).write(record.id, parsed.data);
        if (ok) {
          ctx.pollGuard?.reset('terminal_read', record.id);
        }
        return {
          sessionId: record.id,
          ok,
          ...(ok ? {} : { status: record.status }),
        };
      },
    }),
    tool('terminal_read', {
      group: 'core',
      description:
        'Read output of a terminal session or background job (name or session id from the same organization) and return { sessionId, status, exitCode, output, since, nextSince, truncated, matched?, error? }. Non-destructive and shared: reading does not consume output and may interleave with the user typing in the same session. Page with since set to the previous nextSince; unknown or cross-org sessions return status "missing" with an error. Output is clipped to the agent tool-output budget with a marker naming the full output file (when the job has one) and the since offset to continue. Optional until regex blocks up to timeout_ms (max 30s) until raw output since since matches, the session exits, or timeout; matched output includes echoed input and ANSI sequences, so anchor patterns to output-only text. Reading again after new output arrived is allowed; unchanged repeated reads while running return poll_loop_denied. Agent-started jobs report their exit in this thread when exit reporting is available.',
      operations: ['process'],
      sideEffect: 'read',
      input: {
        type: 'object',
        properties: {
          session: {
            type: 'string',
            description: 'Session name or id from the org terminal list.',
          },
          since: {
            type: 'integer',
            minimum: 0,
            description:
              'Character offset from a previous nextSince; default 0 re-reads the retained buffer.',
          },
          until: {
            type: 'string',
            description:
              'Regex tested against output since since; blocks until it matches, the session exits, or timeout_ms elapses. Matched text includes echoed input and ANSI sequences.',
          },
          timeout_ms: {
            type: 'integer',
            minimum: 0,
            maximum: READ_TIMEOUT_MAX_MS,
            description: `Max wait for until in ms (0..${READ_TIMEOUT_MAX_MS}, default 0).`,
          },
        },
        required: ['session'],
      },
      execute: async (input, ctx) => {
        const parsed = input as TerminalReadInput;
        const record = resolveJob(ports, parsed.session);
        if (record === null) {
          return {
            sessionId: parsed.session,
            status: 'missing',
            exitCode: null,
            output: '',
            since: 0,
            nextSince: 0,
            truncated: false,
            error: `unknown session: ${parsed.session}`,
          };
        }
        const since = Math.max(0, parsed.since ?? 0);
        const timeoutMs = Math.min(Math.max(0, parsed.timeout_ms ?? 0), READ_TIMEOUT_MAX_MS);
        const untilRe = parsed.until === undefined ? compileUntil('') : compileUntil(parsed.until);
        if (parsed.until !== undefined && untilRe === null) {
          return {
            sessionId: record.id,
            status: record.status,
            exitCode: record.exitCode,
            output: '',
            since,
            nextSince: since,
            truncated: false,
            error: `invalid until pattern: ${parsed.until}`,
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
      },
    }),
    tool('terminal_kill', {
      group: 'core',
      description:
        'Kill a terminal session or background job (name or session id from the same organization) and return { sessionId, status, ok }. ok:false with status "missing" means unknown or cross-org; killing an already finished job returns ok:false with its status. For a user-opened session this also terminates the shell the user is working in, so prefer sending 0x03 (Ctrl+C) to its stdin when only the foreground command should stop.',
      operations: ['process'],
      sideEffect: 'write',
      input: {
        type: 'object',
        properties: {
          session: {
            type: 'string',
            description: 'Session name or id from the org terminal list.',
          },
        },
        required: ['session'],
      },
      execute(input) {
        const parsed = input as TerminalKillInput;
        const record = resolveJob(ports, parsed.session);
        if (record === null) {
          return { sessionId: parsed.session, status: 'missing', ok: false };
        }
        const ok = jobs(ports).kill(record.id);
        return {
          sessionId: record.id,
          status: jobs(ports).get(record.id)?.status ?? record.status,
          ok,
        };
      },
    }),
    tool('terminal_list', {
      group: 'core',
      description:
        'List terminal sessions and background jobs of this org and return { sessions: [{ sessionId, name?, title, status, mode, origin, target, createdAt }] }. Includes sessions opened by the user (origin "user"); address them by session id or name from the same organization. The user can rename any session from the sidebar, so a session name may come from them. Repeated unchanged listings while a job is running return poll_loop_denied; agent-started jobs report their exit when exit reporting is available.',
      operations: ['process'],
      sideEffect: 'read',
      input: { type: 'object', properties: {} },
      execute() {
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
      },
    }),
  ];
}
