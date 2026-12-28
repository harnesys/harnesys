import type {
  HarnessDriver,
  HarnessDriverSession,
  HarnessEnvironment,
  HarnessModelInfo,
  HarnessProbeResult,
  HarnessSessionInput,
} from '../driver.ts';
import { parseClaudeModelsFrame } from './claude-protocol.ts';
import { ClaudeDriverSession } from './claude-session.ts';
import {
  baseEnv,
  probeVersionBinary,
  randomRequestId,
  resolveExecutable,
  runSyncCommand,
} from './probe.ts';
import { isRecord } from './protocol.ts';
import { ChildLineProcess } from './shared.ts';

export { buildClaudeArgv } from './claude-protocol.ts';

export class ClaudeDriver implements HarnessDriver {
  readonly id = 'claude';
  readonly label = 'Claude Code';

  async probe(environment: HarnessEnvironment): Promise<HarnessProbeResult> {
    const probe = probeVersionBinary(environment, 'claude');
    if (!probe.result.available || probe.binary === null) {
      return probe.result;
    }
    const env = baseEnv({ PATH: environment.pathEnv });
    const auth = runSyncCommand([probe.binary, 'auth', 'status'], env);
    const authText = `${auth.stdout}\n${auth.stderr}`;
    if (
      (auth.exitCode === 0 && isLoggedOut(auth.stdout)) ||
      /not logged in|logged out/i.test(authText)
    ) {
      return { ...probe.result, available: false, unavailableReason: 'auth_missing' };
    }
    return probe.result;
  }

  async listModels(environment: HarnessEnvironment): Promise<HarnessModelInfo[]> {
    const env = baseEnv({ PATH: environment.pathEnv });
    const requested = environment.binaryPath?.trim() || 'claude';
    const binary = resolveExecutable(requested, env);
    if (binary === null) {
      return [];
    }
    const requestId = randomRequestId('harnesys-models');
    let resolveModels: ((models: HarnessModelInfo[]) => void) | null = null;
    const result = new Promise<HarnessModelInfo[]>((resolve) => {
      resolveModels = resolve;
    });
    const child = new ChildLineProcess(
      [
        binary,
        '-p',
        '--input-format',
        'stream-json',
        '--output-format',
        'stream-json',
        '--verbose',
        '--no-session-persistence',
      ],
      {
        cwd: process.cwd(),
        env,
        onLine: (line) => {
          const models = parseClaudeModelsFrame(line, requestId);
          if (models !== null) {
            resolveModels?.(models);
            resolveModels = null;
          }
        },
      },
    );
    child.writeLine({
      type: 'control_request',
      request_id: requestId,
      request: { subtype: 'initialize', sdkVersion: '0.0.0', protocolVersion: '1.0' },
    });
    try {
      return await withTimeoutFallback(result);
    } finally {
      await child.terminate().catch(() => undefined);
    }
  }

  async createSession(input: HarnessSessionInput): Promise<HarnessDriverSession> {
    const session = new ClaudeDriverSession(input);
    try {
      await session.initialize();
      return session;
    } catch (error) {
      await session.close();
      throw error;
    }
  }

  async resumeSession(
    input: HarnessSessionInput & { nativeSessionId: string },
  ): Promise<HarnessDriverSession> {
    return this.createSession({
      ...input,
      resumeNativeSessionId: input.nativeSessionId,
    });
  }
}

function isLoggedOut(stdout: string): boolean {
  try {
    const parsed: unknown = JSON.parse(stdout);
    return isRecord(parsed) && parsed.loggedIn === false;
  } catch {
    return false;
  }
}

async function withTimeoutFallback(
  promise: Promise<HarnessModelInfo[]>,
): Promise<HarnessModelInfo[]> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<HarnessModelInfo[]>((resolve) => {
    timer = setTimeout(() => resolve([]), 8000);
  });
  try {
    return await Promise.race([promise, timeout]);
  } finally {
    if (timer !== undefined) {
      clearTimeout(timer);
    }
  }
}
