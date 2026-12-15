import type { TriggerInstanceRepositoryPort } from '../../domain/addons/ports/trigger-instance-repository.port.ts';
import type {
  TriggerScriptPendingPost,
  TriggerScriptRunFinish,
  TriggerScriptRunInput,
  TriggerScriptRunLogUpdate,
  TriggerScriptRunRow,
  TriggerScriptRunStart,
} from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { TriggerScriptRunRepositoryPort } from '../../domain/addons/ports/trigger-script-run-repository.port.ts';
import { type ResolveRunCwdInput, RunCwdResolverPort } from '../../domain/thread/run-cwd.port.ts';
import { NullLogger } from './addons.fakes.ts';
import {
  type RegisterPostScriptInput,
  type RunPreScriptInput,
  RunTriggerScriptsUseCase,
} from './triggers/run-trigger-scripts.use-case.ts';
import { TriggerScriptJobService } from './triggers/trigger-script-job.service.ts';
import { TriggerScriptJobExecutor } from './triggers/trigger-script-job-executor.ts';
import type {
  TriggerScriptProcessInput,
  TriggerScriptProcessResult,
} from './triggers/trigger-script-process.port.ts';
import { TriggerScriptProcessPort } from './triggers/trigger-script-process.port.ts';

export class FakeScriptProcess extends TriggerScriptProcessPort {
  calls: TriggerScriptProcessInput[] = [];
  results: TriggerScriptProcessResult[] = [];

  async run(input: TriggerScriptProcessInput): Promise<TriggerScriptProcessResult> {
    this.calls.push(input);
    return (
      this.results.shift() ?? {
        exitCode: 0,
        stdout: '',
        stderr: '',
        durationMs: 1,
        timedOut: false,
        aborted: false,
      }
    );
  }
}

export class FakeRunCwd extends RunCwdResolverPort {
  cwd: string | null = '/workspace';
  inputs: ResolveRunCwdInput[] = [];

  override async resolve(input: ResolveRunCwdInput): Promise<string | null> {
    this.inputs.push(input);
    return this.cwd;
  }
}

export class FakeScriptRuns extends TriggerScriptRunRepositoryPort {
  recorded: TriggerScriptRunInput[] = [];
  running = new Map<string, TriggerScriptRunStart & { stdout: string; stderr: string }>();
  pending = new Map<string, TriggerScriptPendingPost>();
  deferred = new Map<string, string>();

  async record(input: TriggerScriptRunInput): Promise<void> {
    this.recorded.push(input);
  }

  async start(input: TriggerScriptRunStart): Promise<void> {
    this.running.set(input.id, { ...input, stdout: '', stderr: '' });
  }

  async updateLog(input: TriggerScriptRunLogUpdate): Promise<void> {
    const row = this.running.get(input.id);
    if (row !== undefined) {
      row.stdout = input.stdout;
      row.stderr = input.stderr;
    }
  }

  async finish(input: TriggerScriptRunFinish): Promise<boolean> {
    const started = this.running.get(input.id);
    if (started === undefined) {
      return false;
    }
    this.running.delete(input.id);
    this.recorded.push({
      orgId: started.orgId,
      instanceId: started.instanceId,
      addonId: started.addonId,
      stage: started.stage,
      runId: started.runId,
      status: input.status,
      exitCode: input.exitCode,
      durationMs: input.durationMs,
      cwd: started.cwd,
      gateVerdict: input.gateVerdict,
      summary: input.summary,
      stdout: input.stdout,
      stderr: input.stderr,
      createdAt: started.createdAt,
    });
    return true;
  }

  async interruptRunning(
    _orgId: string,
    _finishedAt: string,
    _startedBefore: string,
  ): Promise<void> {
    this.running.clear();
  }

  async list(_orgId: string, _instanceId: string, _limit: number): Promise<TriggerScriptRunRow[]> {
    return [];
  }

  async savePending(input: TriggerScriptPendingPost): Promise<void> {
    this.pending.set(input.runId, input);
  }

  async takePending(_orgId: string, runId: string): Promise<TriggerScriptPendingPost | null> {
    const pending = this.pending.get(runId) ?? null;
    this.pending.delete(runId);
    return pending;
  }

  async removePendingForInstance(_orgId: string, instanceId: string): Promise<void> {
    for (const [runId, pending] of this.pending) {
      if (pending.instanceId === instanceId) {
        this.pending.delete(runId);
      }
    }
  }

  async saveDeferred(_orgId: string, itemId: string, inputJson: string): Promise<void> {
    this.deferred.set(itemId, inputJson);
  }

  async peekDeferred(_orgId: string, itemId: string): Promise<string | null> {
    return this.deferred.get(itemId) ?? null;
  }

  async dropDeferred(_orgId: string, itemId: string): Promise<void> {
    this.deferred.delete(itemId);
  }
}

export interface TriggerScriptsHarness {
  useCase: RunTriggerScriptsUseCase;
  jobs: TriggerScriptJobService;
  process: FakeScriptProcess;
  cwd: FakeRunCwd;
  runs: FakeScriptRuns;
}

export function buildTriggerScripts(
  triggers: TriggerInstanceRepositoryPort,
): TriggerScriptsHarness {
  const process = new FakeScriptProcess();
  const cwd = new FakeRunCwd();
  const runs = new FakeScriptRuns();
  const useCase = new RunTriggerScriptsUseCase(process, cwd, runs, triggers, new NullLogger());
  const executor = new TriggerScriptJobExecutor(process, runs, new NullLogger());
  return {
    useCase,
    jobs: new TriggerScriptJobService(executor, triggers, useCase, new NullLogger()),
    process,
    cwd,
    runs,
  };
}

export type { RegisterPostScriptInput, RunPreScriptInput };
