import type {
  HarnessDriver,
  HarnessDriverSession,
  HarnessEnvironment,
  HarnessModelInfo,
  HarnessProbeResult,
  HarnessSessionInput,
} from '../driver.ts';
import { listCodexModels, probeCodex } from './codex-probe.ts';
import { CodexDriverSession } from './codex-session.ts';

export class CodexDriver implements HarnessDriver {
  readonly id = 'codex';
  readonly label = 'Codex';

  async probe(environment: HarnessEnvironment): Promise<HarnessProbeResult> {
    return probeCodex(environment);
  }

  async listModels(environment: HarnessEnvironment): Promise<HarnessModelInfo[]> {
    return listCodexModels(environment);
  }

  async createSession(input: HarnessSessionInput): Promise<HarnessDriverSession> {
    const session = new CodexDriverSession(input);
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
