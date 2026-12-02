import type { HostJobRunControl } from '../../../application/hosts/host-job-runner.ts';
import type { FleetEventsPort } from '../../../domain/fleet/fleet-events.port.ts';
import type { FleetHubPort } from '../../../domain/fleet/fleet-hub.port.ts';
import type {
  HostExecInput,
  HostExecPort,
  HostExecResult,
} from '../../../domain/host/host-exec.port.ts';
import { sanitizeSshText } from '../../../domain/host/ssh-error.ts';

const OUTPUT_TAIL_LIMIT = 8 * 1024;

export class HostStepError extends Error {
  constructor(
    readonly stepId: string,
    message: string,
  ) {
    super(message);
    this.name = 'HostStepError';
  }
}

export interface RunStepCommandInput {
  orgId: string;
  hostId: string;
  stepId: string;
  label: string;
  control: HostJobRunControl;
  exec: HostExecPort;
  command: HostExecInput;
  logStdout?: boolean;
}

export function beginStep(control: HostJobRunControl, stepId: string, label: string): void {
  control.setStep(stepId, 'running');
  control.log(`> ${label}`);
}

export function finishStep(control: HostJobRunControl, stepId: string, detail: string): void {
  control.setStep(stepId, 'done', detail);
  control.log(detail);
}

export function skipStep(control: HostJobRunControl, stepId: string, detail: string): void {
  control.setStep(stepId, 'skipped', detail);
  control.log(detail);
}

export function stepIsDone(control: HostJobRunControl, stepId: string): boolean {
  return control.steps().some((step) => step.id === stepId && step.state === 'done');
}

export async function runStepCommand(input: RunStepCommandInput): Promise<HostExecResult> {
  let result: HostExecResult;
  try {
    result = await input.exec.run(input.orgId, input.hostId, input.command);
  } catch (error) {
    const message = sanitizeSshText(errorMessage(error)).slice(0, 1000);
    input.control.setStep(input.stepId, 'failed', message);
    input.control.log(`${input.label} failed: ${message}`);
    throw new HostStepError(input.stepId, message);
  }
  logCommandOutput(input, result);
  if (result.code !== 0) {
    const detail = sanitizeSshText(result.stderr.trim()).slice(-1000);
    const message = `${input.label} failed with exit code ${result.code}${detail ? `: ${detail}` : ''}`;
    input.control.setStep(input.stepId, 'failed', message);
    input.control.log(message);
    throw new HostStepError(input.stepId, message);
  }
  return result;
}

export interface WaitForPeerInput {
  orgId: string;
  nodeId: string | null;
  resolveNodeId(): Promise<string | null>;
  hub: FleetHubPort;
  events: FleetEventsPort;
  timeoutMs: number;
}

export async function waitForPeer(input: WaitForPeerInput): Promise<string> {
  let nodeId = input.nodeId ?? (await input.resolveNodeId());
  if (nodeId !== null && input.hub.hasPeer(nodeId)) {
    return nodeId;
  }
  return new Promise<string>((resolve, reject) => {
    let settled = false;
    let checking = false;
    const cleanup = (): void => {
      clearTimeout(timeout);
      clearInterval(poll);
      unsubscribe();
    };
    const check = async (): Promise<void> => {
      if (settled || checking) {
        return;
      }
      checking = true;
      try {
        nodeId = nodeId ?? (await input.resolveNodeId());
        if (nodeId !== null && input.hub.hasPeer(nodeId)) {
          settled = true;
          cleanup();
          resolve(nodeId);
        }
      } finally {
        checking = false;
      }
    };
    const unsubscribe = input.events.subscribe((orgId) => {
      if (orgId === input.orgId) {
        void check();
      }
    });
    const poll = setInterval(() => void check(), 1000);
    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      cleanup();
      reject(
        new Error(
          `The node did not dial the relay within ${Math.round(input.timeoutMs / 1000)} seconds.`,
        ),
      );
    }, input.timeoutMs);
    void check();
  });
}

function logCommandOutput(input: RunStepCommandInput, result: HostExecResult): void {
  const lines: string[] = [];
  if (input.logStdout !== false) {
    const stdout = sanitizeSshText(result.stdout).trim();
    if (stdout !== '') {
      lines.push(tailOf(stdout));
    }
  }
  const stderr = sanitizeSshText(result.stderr).trim();
  if (stderr !== '') {
    lines.push(tailOf(stderr));
  }
  if (lines.length > 0) {
    input.control.log(`[${input.label}]\n${lines.join('\n')}`);
  }
}

function tailOf(text: string): string {
  return text.length <= OUTPUT_TAIL_LIMIT ? text : text.slice(-OUTPUT_TAIL_LIMIT);
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message.trim() !== ''
    ? error.message
    : 'The SSH command failed.';
}
