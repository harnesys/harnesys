// biome-ignore-all lint/style/noExcessiveLinesPerFile: harness runtime lifecycle and env wiring stay together
// biome-ignore-all lint/complexity/noExcessiveCognitiveComplexity: session lookup, resume fallback and handle wiring are one lifecycle path
import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import type {
  HarnessRunHandle,
  HarnessRunInput,
  HarnessRuntimePort,
  HarnessStreamEvent,
} from 'harnesys';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { ToolchainPort } from '../../domain/toolchain/toolchain.port.ts';
import {
  buildOpencodeEnv,
  copyOpencodeConfigFiles,
  seedOpencodeCredentials,
} from '../eval/drivers/opencode-isolation.ts';
import { resolveExternalCliEnvironment } from '../eval/external-cli-environment.ts';
import type { ScopedTokenStore } from '../mcp-server/scoped-token.ts';
import type {
  HarnessDriverSession,
  HarnessMcpServerConfig,
  HarnessSessionInput,
} from './driver.ts';
import { harnessMcpPolicyFromOptions } from './mcp-tool-scopes.ts';
import { mergeOpencodeConfigContent, opencodeMcpConfig } from './opencode-config.ts';
import type { HarnessRegistry } from './registry.ts';
import { failedHarnessHandle } from './runtime-handles.ts';
import type { HarnessSessionStore } from './session-store.ts';

interface LiveSession {
  session: HarnessDriverSession;
  key: string;
  lastUsedAt: number;
}

export interface HarnessMcpServerBridge {
  origin: string;
  tokenStore: ScopedTokenStore;
}

export interface HarnessRuntimeDeps {
  registry: HarnessRegistry;
  store: HarnessSessionStore;
  layout: HostFsLayoutPort;
  toolchain: Pick<ToolchainPort, 'resolve' | 'overrides'>;
  mcpServer?: HarnessMcpServerBridge;
}

function keyOf(input: HarnessRunInput): string {
  return `${input.orgId}:${input.threadId}:${input.agent.id}:${input.driver}`;
}

export class HarnessRuntimeService implements HarnessRuntimePort {
  private readonly live = new Map<string, LiveSession>();

  constructor(private readonly deps: HarnessRuntimeDeps) {}

  private async buildSessionInput(input: HarnessRunInput): Promise<HarnessSessionInput> {
    const environment = resolveExternalCliEnvironment(
      this.deps.toolchain,
      input.orgId,
      input.driver,
    );
    const environmentBinaryPath = environment.binaryPath;
    const mcpServers = await this.mcpServersFor(input);
    const env = await this.buildEnv(input, environmentBinaryPath, environment.pathEnv, mcpServers);
    const model = input.model;
    const effort = input.effort;
    const mode = input.mode;
    const options = input.options;
    return {
      orgId: input.orgId,
      threadId: input.threadId,
      agentId: input.agent.id,
      cwd: input.cwd || process.cwd(),
      instructions: input.agent.prompts.main?.instructions ?? '',
      ...(model === undefined ? {} : { model }),
      ...(effort === undefined ? {} : { effort }),
      ...(mode === undefined ? {} : { mode }),
      ...(options === undefined ? {} : { options }),
      env,
      binaryPath: environmentBinaryPath,
      ...(mcpServers.length === 0 ? {} : { mcpServers }),
      persistSession: input.persistSession,
    };
  }

  private async mcpServersFor(input: HarnessRunInput): Promise<HarnessMcpServerConfig[]> {
    const bridge = this.deps.mcpServer;
    if (bridge === undefined) {
      return [];
    }
    try {
      const policy = harnessMcpPolicyFromOptions(input.options);
      if (!policy.include) {
        return [];
      }
      const scopes = policy.scopes;
      const issued = await bridge.tokenStore.issue({
        orgId: input.orgId,
        agentId: input.agent.id,
        threadId: input.threadId,
        label: 'harness-runtime',
        ...(scopes === undefined ? {} : { scopes }),
      });
      const url = `${bridge.origin.replace(/\/$/, '')}/api/mcp/${encodeURIComponent(input.orgId)}`;
      return [
        {
          name: 'harnesys',
          transport: 'http',
          url,
          headers: { Authorization: `Bearer ${issued.token}` },
        },
      ];
    } catch {
      return [];
    }
  }

  private async buildEnv(
    input: HarnessRunInput,
    binaryPath: string | null,
    pathEnv: string,
    mcpServers: readonly HarnessMcpServerConfig[],
  ): Promise<Record<string, string>> {
    const extra = input.env ?? {};
    if (input.driver !== 'opencode') {
      const env: Record<string, string> = {
        PATH: pathEnv || process.env.PATH || '/usr/local/bin:/usr/bin:/bin',
        HOME: process.env.HOME ?? homedir(),
        USER: process.env.USER ?? '',
        LANG: process.env.LANG ?? 'en_US.UTF-8',
        TERM: process.env.TERM ?? 'dumb',
      };
      for (const [key, value] of Object.entries(extra)) {
        env[key] = value;
      }
      return env;
    }
    const root = join(this.deps.layout.orgDir(input.orgId), 'harness', 'opencode');
    const home = join(root, 'home');
    const configDir = join(home, '.config', 'opencode');
    const dataHome = join(home, '.local', 'share');
    const cacheDir = join(home, '.cache');
    const stateDir = join(home, '.local', 'state');
    const tmpDir = join(root, 'tmp');
    for (const dir of [
      root,
      home,
      configDir,
      join(dataHome, 'opencode'),
      cacheDir,
      stateDir,
      tmpDir,
    ]) {
      mkdirSync(dir, { recursive: true, mode: 0o700 });
    }
    const configCopy = copyOpencodeConfigFiles(configDir, cacheDir);
    const env = buildOpencodeEnv(
      home,
      {
        OPENCODE_CONFIG_DIR: configDir,
        XDG_DATA_HOME: dataHome,
        XDG_CACHE_HOME: cacheDir,
        XDG_STATE_HOME: stateDir,
        OPENCODE_DISABLE_AUTOUPDATE: '1',
        ...configCopy.configEnv,
        ...extra,
      },
      configCopy.allowedEnvKeys,
      pathEnv,
    );
    seedOpencodeCredentials({
      paneDir: root,
      paneHome: home,
      env,
      binaryPath: binaryPath ?? undefined,
      pathEnv,
    });
    if (mcpServers.length > 0) {
      const mcp = opencodeMcpConfig(mcpServers, input.options);
      if (Object.keys(mcp).length > 0) {
        env.OPENCODE_CONFIG_CONTENT = mergeOpencodeConfigContent(
          typeof env.OPENCODE_CONFIG_CONTENT === 'string' ? env.OPENCODE_CONFIG_CONTENT : undefined,
          mcp,
        );
      }
    }
    return env;
  }

  async run(input: HarnessRunInput): Promise<HarnessRunHandle> {
    const driver = this.deps.registry.get(input.driver);
    if (driver === undefined) {
      return failedHarnessHandle(
        'harness_driver_missing',
        `harness driver "${input.driver}" is not registered`,
      );
    }
    const key = keyOf(input);
    const live = this.live.get(key);
    let session: HarnessDriverSession | null = live?.session ?? null;
    let notice: string | undefined;
    if (session === null) {
      const sessionInput = await this.buildSessionInput(input);
      if (input.resume !== undefined && input.resume !== null) {
        const persisted = this.deps.store.get(
          input.orgId,
          input.threadId,
          input.agent.id,
          input.driver,
        );
        if (persisted !== null && driver.resumeSession !== undefined) {
          try {
            session = await driver.resumeSession({
              ...sessionInput,
              nativeSessionId: persisted.nativeSessionId,
              resumeNativeSessionId: persisted.nativeSessionId,
            });
          } catch (error) {
            return failedHarnessHandle(
              'harness_session_lost',
              `could not resume ${input.driver} session after restart: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        } else {
          return failedHarnessHandle(
            'harness_session_lost',
            `${input.driver} session was lost while waiting for input`,
          );
        }
      } else {
        const persisted = this.deps.store.get(
          input.orgId,
          input.threadId,
          input.agent.id,
          input.driver,
        );
        if (persisted !== null && driver.resumeSession !== undefined) {
          try {
            session = await driver.resumeSession({
              ...sessionInput,
              nativeSessionId: persisted.nativeSessionId,
              resumeNativeSessionId: persisted.nativeSessionId,
            });
          } catch {
            notice = `${input.driver} session could not be resumed; started a new session`;
          }
        }
        if (session === null) {
          try {
            session = await driver.createSession(sessionInput);
          } catch (error) {
            return failedHarnessHandle(
              'harness_session_failed',
              `could not start ${input.driver}: ${error instanceof Error ? error.message : String(error)}`,
            );
          }
        }
      }
      if (session === null) {
        return failedHarnessHandle('harness_session_failed', `could not start ${input.driver}`);
      }
      if (input.persistSession) {
        this.live.set(key, { session, key, lastUsedAt: Date.now() });
        if (session.nativeSessionId !== null && session.nativeSessionId !== undefined) {
          this.deps.store.set(
            input.orgId,
            input.threadId,
            input.agent.id,
            input.driver,
            session.nativeSessionId,
          );
        }
      }
    } else if (live !== undefined) {
      live.lastUsedAt = Date.now();
    }
    const active = session;
    const inner = active.runTurn({
      input: input.input,
      ...(input.resume === undefined ? {} : { resume: input.resume }),
      ...(input.signal === undefined ? {} : { signal: input.signal }),
    });
    const events = (async function* (): AsyncIterable<HarnessStreamEvent> {
      if (notice !== undefined) {
        yield { type: 'run.notice', code: 'harness_session_reset', message: notice };
      }
      try {
        for await (const event of inner) {
          yield event;
        }
      } finally {
        if (
          active.nativeSessionId !== null &&
          active.nativeSessionId !== undefined &&
          input.persistSession
        ) {
          // Keep the store fresh in case the driver assigned a session later.
        }
        if (!input.persistSession) {
          await active.close().catch(() => undefined);
        }
      }
    })();
    if (
      active.nativeSessionId !== null &&
      active.nativeSessionId !== undefined &&
      input.persistSession
    ) {
      this.deps.store.set(
        input.orgId,
        input.threadId,
        input.agent.id,
        input.driver,
        active.nativeSessionId,
      );
    }
    return {
      events,
      cancel: async (reason?: string): Promise<void> => {
        await active.cancel(reason ?? 'cancelled').catch(() => undefined);
      },
    };
  }

  async closeAll(): Promise<void> {
    const sessions = [...this.live.values()].map((entry) => entry.session);
    this.live.clear();
    await Promise.all(sessions.map((session) => session.close().catch(() => undefined)));
  }
}
