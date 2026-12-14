import { Inject, Injectable, Logger } from '@harnesys/brix';
import { runShellProcess } from 'harnesys';
import {
  type TriggerScriptProcessInput,
  TriggerScriptProcessPort,
  type TriggerScriptProcessResult,
  type TriggerScriptRunMeta,
} from '../../../application/addons/triggers/trigger-script-process.port.ts';
import { AutomationActivityPort } from '../../../domain/automations/automation-activity.port.ts';
import {
  TerminalSessionsPort,
  type TerminalStreamHandle,
} from '../../../domain/terminal/terminal-session.port.ts';

const TERMINAL_TITLE_MAX = 80;

interface TerminalState {
  handle: TerminalStreamHandle | null;
}

interface FinishRunArgs {
  input: TriggerScriptProcessInput;
  trackActivity: boolean;
  normalize: (chunk: string) => string;
  terminal: TerminalState;
  result: TriggerScriptProcessResult | undefined;
  failure: string | undefined;
}

@Injectable()
export class TriggerScriptProcessAdapter extends TriggerScriptProcessPort {
  private readonly logger: Logger;

  constructor(
    private readonly terminals: TerminalSessionsPort,
    private readonly activity: AutomationActivityPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('addon-trigger-script-terminal');
  }

  override async run(input: TriggerScriptProcessInput): Promise<TriggerScriptProcessResult> {
    const controller = new AbortController();
    const unlink = linkAbortSignal(input.signal, controller);
    const trackActivity = input.meta.test !== true;
    this.beginActivity(input.meta, trackActivity);
    const normalize = createOutputNormalizer();
    const terminal: TerminalState = { handle: null };
    let result: TriggerScriptProcessResult | undefined;
    let failure: string | undefined;
    try {
      terminal.handle = this.openTerminal(input, () => controller.abort());
      if (controller.signal.aborted) {
        result = abortedResult();
        return result;
      }
      result = await this.runShell(input, controller.signal, normalize, terminal);
      return result;
    } catch (error) {
      failure = errorMessage(error);
      throw error;
    } finally {
      unlink();
      this.finishRun({ input, trackActivity, normalize, terminal, result, failure });
    }
  }

  private beginActivity(meta: TriggerScriptRunMeta, track: boolean): void {
    if (!track) {
      return;
    }
    try {
      this.activity.begin(meta.orgId, meta.instanceId, `${meta.addonId}.${meta.triggerId}`);
    } catch (error) {
      this.logger.warn(
        { orgId: meta.orgId, instanceId: meta.instanceId, error: errorMessage(error) },
        'trigger script activity begin failed',
      );
    }
  }

  private endActivity(meta: TriggerScriptRunMeta, track: boolean): void {
    if (!track) {
      return;
    }
    try {
      this.activity.end(meta.orgId, meta.instanceId);
    } catch (error) {
      this.logger.warn(
        { orgId: meta.orgId, instanceId: meta.instanceId, error: errorMessage(error) },
        'trigger script activity end failed',
      );
    }
  }

  private runShell(
    input: TriggerScriptProcessInput,
    signal: AbortSignal,
    normalize: (chunk: string) => string,
    terminal: TerminalState,
  ): Promise<TriggerScriptProcessResult> {
    return runShellProcess({
      command: input.script.command,
      ...(input.script.args === undefined
        ? {}
        : { argv: [input.script.command, ...input.script.args] }),
      shell: input.script.shell,
      cwd: input.cwd,
      env: scriptEnv(input.script.env, input.env),
      stdin: input.stdin,
      timeoutS: input.script.timeoutS,
      signal,
      onOutput: (stream, chunk) => {
        this.appendTerminal(terminal, normalize(chunk), input.meta);
        this.forwardOutput(input, stream, chunk);
      },
      ...(input.captureLimitChars === undefined
        ? {}
        : { captureLimitChars: input.captureLimitChars }),
    });
  }

  private appendTerminal(terminal: TerminalState, text: string, meta: TriggerScriptRunMeta): void {
    const handle = terminal.handle;
    if (handle === null) {
      return;
    }
    try {
      handle.append(text);
    } catch (error) {
      terminal.handle = null;
      this.logger.warn(
        { orgId: meta.orgId, instanceId: meta.instanceId, error: errorMessage(error) },
        'trigger script terminal append failed',
      );
    }
  }

  private forwardOutput(
    input: TriggerScriptProcessInput,
    stream: 'stdout' | 'stderr',
    chunk: string,
  ): void {
    try {
      input.onOutput?.(stream, chunk);
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.meta.orgId,
          instanceId: input.meta.instanceId,
          error: errorMessage(error),
        },
        'trigger script output callback failed',
      );
    }
  }

  private finishRun(args: FinishRunArgs): void {
    const { input, trackActivity, normalize, terminal, result, failure } = args;
    try {
      const note = terminalNoteOf(input, result, failure);
      if (note !== undefined) {
        this.appendTerminal(terminal, normalize(note), input.meta);
      }
      terminal.handle?.finish(result?.exitCode ?? null);
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.meta.orgId,
          instanceId: input.meta.instanceId,
          error: errorMessage(error),
        },
        'trigger script terminal finalization failed',
      );
    } finally {
      this.endActivity(input.meta, trackActivity);
    }
  }

  private openTerminal(
    input: TriggerScriptProcessInput,
    onStop: () => void,
  ): TerminalStreamHandle | null {
    try {
      return this.terminals.openStream({
        orgId: input.meta.orgId,
        cwd: input.cwd,
        title: terminalTitleOf(input.meta),
        origin: 'automation',
        readOnly: true,
        onStop,
      });
    } catch (error) {
      this.logger.warn(
        {
          orgId: input.meta.orgId,
          instanceId: input.meta.instanceId,
          error: errorMessage(error),
        },
        'trigger script terminal unavailable; running without live view',
      );
      return null;
    }
  }
}

function linkAbortSignal(signal: AbortSignal | undefined, controller: AbortController): () => void {
  if (signal === undefined) {
    return () => {};
  }
  if (signal.aborted) {
    controller.abort();
    return () => {};
  }
  const abort = (): void => controller.abort();
  signal.addEventListener('abort', abort, { once: true });
  return () => signal.removeEventListener('abort', abort);
}

function abortedResult(): TriggerScriptProcessResult {
  return {
    exitCode: null,
    stdout: '',
    stderr: '',
    durationMs: 0,
    timedOut: false,
    aborted: true,
  };
}

function terminalTitleOf(meta: TriggerScriptRunMeta): string {
  const label = meta.label?.trim() || 'Automation';
  const stage = meta.stage === 'pre' ? 'pre-run' : 'post-run';
  const test = meta.test === true ? ' (test)' : '';
  const title = `${label} · ${stage} script${test}`;
  return title.length <= TERMINAL_TITLE_MAX ? title : `${title.slice(0, TERMINAL_TITLE_MAX - 1)}…`;
}

function terminalNoteOf(
  input: TriggerScriptProcessInput,
  result: TriggerScriptProcessResult | undefined,
  failure: string | undefined,
): string | undefined {
  if (failure !== undefined) {
    return `\r\n[script error: ${failure}]\r\n`;
  }
  if (result === undefined) {
    return undefined;
  }
  if (result.spawnError !== undefined) {
    return `\r\n[spawn error: ${result.spawnError}]\r\n`;
  }
  if (result.timedOut) {
    return `\r\n[timed out after ${input.script.timeoutS}s]\r\n`;
  }
  if (result.aborted) {
    return '\r\n[stopped]\r\n';
  }
  return undefined;
}

function createOutputNormalizer(): (chunk: string) => string {
  let atCarriageReturn = false;
  return (chunk) => {
    let output = '';
    for (const char of chunk) {
      if (char === '\n' && !atCarriageReturn) {
        output += '\r\n';
      } else {
        output += char;
      }
      atCarriageReturn = char === '\r';
    }
    return output;
  };
}

function scriptEnv(
  declared: Record<string, string> | undefined,
  harness: Record<string, string> | undefined,
): Record<string, string> {
  const env: Record<string, string> = {};
  for (const key of ['PATH', 'HOME', 'LANG', 'TMPDIR']) {
    const value = process.env[key];
    if (value !== undefined) {
      env[key] = value;
    }
  }
  if (declared !== undefined) {
    Object.assign(env, declared);
  }
  if (harness !== undefined) {
    Object.assign(env, harness);
  }
  return env;
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.length > 0 ? error.message : String(error);
}
