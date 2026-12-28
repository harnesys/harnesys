import type {
  HarnessDriver,
  HarnessDriverSession,
  HarnessEnvironment,
  HarnessProbeResult,
  HarnessSessionInput,
} from '../driver.ts';
import { AcpDriverSession } from './acp-session.ts';
import { probeVersionBinary } from './probe.ts';

export interface AcpDriverOptions {
  id?: string;
  label?: string;
  command?: string[];
}

export class AcpDriver implements HarnessDriver {
  readonly id: string;
  readonly label: string;
  private readonly command: string[];

  constructor(options: AcpDriverOptions = {}) {
    this.id = options.id ?? 'acp';
    this.label = options.label ?? 'Agent Client Protocol';
    this.command = options.command ?? ['opencode', 'acp'];
  }

  async probe(environment: HarnessEnvironment): Promise<HarnessProbeResult> {
    return probeVersionBinary(environment, this.command[0] ?? 'opencode').result;
  }

  async createSession(input: HarnessSessionInput): Promise<HarnessDriverSession> {
    const session = new AcpDriverSession(input, this.command, this.id);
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

export { acpMcpServers } from './acp-protocol.ts';
