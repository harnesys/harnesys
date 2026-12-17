import { lstat, realpath, rmdir } from 'node:fs/promises';
import { isAbsolute, join, relative, sep } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { EvalCriterion } from '@harnesys/contracts';
import { type EvalCheckerInput, EvalCheckerPort } from '../../domain/eval/eval-checker.port.ts';
import type { EvalGradeContext, EvalGraderResult } from '../../domain/eval/eval-grader.port.ts';
import {
  EVAL_MAX_CHECKER_OUTPUT_CHARS,
  EVAL_MAX_COMMAND_TIMEOUT_MS,
} from '../../domain/eval/eval-lab-policy.ts';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  ensureEvalSandboxDir,
  evalSandboxRoot,
  removeEvalSandboxDir,
  writeEvalOwnerMarker,
} from './eval-sandbox-roots.ts';
import { copyWorkspaceDirectory, workspaceJoinSafe } from './eval-workspace-files.ts';
import {
  buildWhitelistedEnv,
  type CliProcess,
  cancelDetachedProcess,
  collectStderrBounded,
  sanitizeCliErrorText,
  sanitizeCliOutputText,
  spawnDetached,
} from './isolated-cli-home.ts';
import { checkerResultOf, evaluateDeclarativeCriterion } from './local-eval-checker.rules.ts';

const OUTPUT_CAPTURE_BYTES = EVAL_MAX_CHECKER_OUTPUT_CHARS * 4;

type CommandCriterion = Extract<EvalCriterion, { kind: 'command' }>;

interface CheckSandbox {
  checkDir: string;
  copyRoot: string;
  checkHome: string;
  cwd: string;
}

function isInside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${sep}`) && !isAbsolute(rel));
}

function errorMessage(error: unknown): string {
  return sanitizeCliErrorText(error instanceof Error ? error.message : String(error), 400);
}

function commandRationale(timedOut: boolean, passed: boolean, exitCode: number | null): string {
  if (timedOut) {
    return 'command_timed_out';
  }
  if (passed) {
    return 'command_exited_zero';
  }
  if (exitCode !== null) {
    return `command_exit_${exitCode}`;
  }
  return 'command_terminated_signal';
}

@Injectable()
export class LocalEvalCheckerAdapter extends EvalCheckerPort {
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('local-eval-checker');
  }

  override async check(input: EvalCheckerInput): Promise<EvalGraderResult[]> {
    const results: EvalGraderResult[] = [];
    for (const criterion of input.criteria) {
      if (criterion.kind === 'judge') {
        continue;
      }
      if (criterion.kind === 'command') {
        results.push(await this.runCommand(input, criterion));
        continue;
      }
      results.push(await evaluateDeclarativeCriterion(input, criterion));
    }
    return results;
  }

  private async prepareSandbox(
    input: EvalGradeContext,
    criterion: CommandCriterion,
  ): Promise<CheckSandbox> {
    const home = this.layout.home();
    await ensureEvalSandboxDir(home, 'checks', [input.runId]);
    await removeEvalSandboxDir(home, 'checks', [input.runId, criterion.id]);
    const checkDir = await ensureEvalSandboxDir(home, 'checks', [input.runId, criterion.id]);
    const copyRoot = join(checkDir, 'workspace');
    const checkHome = join(checkDir, 'home');
    for (const name of ['workspace', 'home', 'tmp']) {
      await ensureEvalSandboxDir(home, 'checks', [input.runId, criterion.id, name]);
    }
    if (input.workspaceDir !== null) {
      await copyWorkspaceDirectory(input.workspaceDir, copyRoot);
    }
    await writeEvalOwnerMarker(checkDir, {
      pid: process.pid,
      createdAt: new Date().toISOString(),
      kind: 'checks',
      orgId: input.orgId,
      benchId: input.benchId,
      trialId: input.trialId,
      runId: input.runId,
      checkId: criterion.id,
    });
    const cwd = await this.resolveCwd(copyRoot, criterion.cwd);
    return { checkDir, copyRoot, checkHome, cwd };
  }

  private async runCommand(
    input: EvalGradeContext,
    criterion: CommandCriterion,
  ): Promise<EvalGraderResult> {
    let checkDir: string | null = null;
    try {
      const sandbox = await this.prepareSandbox(input, criterion);
      checkDir = sandbox.checkDir;
      const env = buildWhitelistedEnv(sandbox.checkHome, {}, {});
      return await this.executeCommand(input, criterion, sandbox, env);
    } catch (error) {
      this.logger.warn(
        { runId: input.runId, checkId: criterion.id, error: errorMessage(error) },
        'eval checker command setup failed',
      );
      return checkerResultOf(criterion, false, 'command_setup_failed', {
        reason: errorMessage(error),
      });
    } finally {
      if (checkDir !== null) {
        await removeEvalSandboxDir(this.layout.home(), 'checks', [input.runId, criterion.id]).catch(
          (error: unknown) => {
            this.logger.warn(
              { runId: input.runId, checkId: criterion.id, error: errorMessage(error) },
              'eval checker cleanup failed',
            );
          },
        );
        await rmdir(join(evalSandboxRoot(this.layout.home(), 'checks'), input.runId)).catch(
          () => undefined,
        );
      }
    }
  }

  private async executeCommand(
    input: EvalGradeContext,
    criterion: CommandCriterion,
    sandbox: CheckSandbox,
    env: Record<string, string>,
  ): Promise<EvalGraderResult> {
    let proc: CliProcess<'ignore'>;
    try {
      proc = spawnDetached(criterion.argv, { cwd: sandbox.cwd, env, stdin: 'ignore' });
    } catch (error) {
      return checkerResultOf(criterion, false, 'command_spawn_failed', {
        reason: errorMessage(error),
      });
    }
    const exitPromise = proc.exited.catch(() => null);
    const stdoutPromise = collectStderrBounded(proc.stdout, OUTPUT_CAPTURE_BYTES);
    const stderrPromise = collectStderrBounded(proc.stderr, OUTPUT_CAPTURE_BYTES);
    const timeoutMs = Math.min(criterion.timeoutMs, EVAL_MAX_COMMAND_TIMEOUT_MS);
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<'timeout'>((resolve) => {
      timer = setTimeout(() => resolve('timeout'), timeoutMs);
    });
    const outcome = await Promise.race([
      proc.exited.then(
        () => 'exit' as const,
        () => 'exit' as const,
      ),
      timeout,
    ]);
    if (timer !== undefined) {
      clearTimeout(timer);
    }
    if (outcome === 'timeout') {
      timedOut = true;
      await cancelDetachedProcess(proc, exitPromise);
    }
    const [rawStdout, rawStderr] = await Promise.all([stdoutPromise, stderrPromise]);
    const redaction = {
      panePaths: [sandbox.checkDir, sandbox.copyRoot, input.workspaceDir ?? sandbox.checkDir],
    };
    const stdout = sanitizeCliOutputText(rawStdout, redaction, EVAL_MAX_CHECKER_OUTPUT_CHARS);
    const stderr = sanitizeCliOutputText(rawStderr, redaction, EVAL_MAX_CHECKER_OUTPUT_CHARS);
    const exitCode = timedOut ? null : proc.exitCode;
    const signal = proc.signalCode === null ? null : String(proc.signalCode);
    const passed = !timedOut && exitCode === 0;
    return checkerResultOf(criterion, passed, commandRationale(timedOut, passed, exitCode), {
      exitCode,
      signal,
      timedOut,
      timeoutMs,
      stdout,
      stderr,
    });
  }

  private async resolveCwd(copyRoot: string, cwd: string | undefined): Promise<string> {
    const target = cwd === undefined ? copyRoot : workspaceJoinSafe(copyRoot, cwd);
    const info = await lstat(target).catch(() => null);
    if (info === null || info.isSymbolicLink() || !info.isDirectory()) {
      throw new Error('command_cwd_invalid');
    }
    const rootReal = await realpath(copyRoot);
    const targetReal = await realpath(target);
    if (!isInside(rootReal, targetReal)) {
      throw new Error('command_cwd_escapes_workspace');
    }
    return targetReal;
  }
}
