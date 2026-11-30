import { chmodSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { Inject, Injectable, Logger } from '@harnesys/brix';
import type { HostConnectionStatus, SshTransport } from '@harnesys/contracts';
import { HostConnectionException, HostNotFoundException } from '../../../domain/host/host.error.ts';
import type { HostConnectionRecord } from '../../../domain/host/host-connection-repository.port.ts';
import { HostConnectionRepositoryPort } from '../../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../../domain/host/host-events.port.ts';
import type { HostExecResult } from '../../../domain/host/host-exec.port.ts';
import { HostKeyTrustPort } from '../../../domain/host/host-key-trust.port.ts';
import { sanitizeSshText } from '../../../domain/host/ssh-error.ts';
import {
  type HostMasterListener,
  type SshMasterInfo,
  SshMasterPort,
  type SshMasterProbeDraft,
} from '../../../domain/host/ssh-master.port.ts';
import { HostFsLayoutPort } from '../../../domain/machine/host-fs-layout.port.ts';
import { MachineConfigPort } from '../../../domain/machine/machine-config.port.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import {
  masterArgs,
  masterControlArgs,
  type SshDestination,
  type SshTunnelSpec,
} from './ssh-argv.ts';
import { withMaterializedCredentials } from './ssh-credentials.ts';
import { failureFor, sshTransport, toFailure } from './ssh-failure.ts';
import {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  connectedStatus,
  controlHash,
  createMasterEntry,
  MASTER_TIMEOUT_MS,
  type MasterEntry,
} from './ssh-master-entry.ts';
import { probeDraft } from './ssh-probe.ts';
import { runSshProcess } from './ssh-process.ts';

const CONTROL_TIMEOUT_MS = 5_000;
const SUPERVISOR_INTERVAL_MS = 20_000;
const DEFAULT_RELAY_PORT = 47474;

@Injectable()
export class SshMasterAdapter extends SshMasterPort {
  private readonly masters = new Map<string, MasterEntry>();
  private readonly listeners = new Set<HostMasterListener>();
  private readonly logger: Logger;

  constructor(
    private readonly layout: HostFsLayoutPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly events: HostEventsPort,
    private readonly trust: HostKeyTrustPort,
    private readonly secrets: SecretStorePort,
    private readonly machine: MachineConfigPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('SshMaster');
  }

  async ensure(orgId: string, connectionId: string): Promise<SshMasterInfo> {
    const key = `${orgId}:${connectionId}`;
    const existing = this.masters.get(key);
    if (existing?.inflight) {
      return existing.inflight;
    }
    const connection = this.connections.findById(orgId, connectionId);
    if (connection === null) {
      throw new HostNotFoundException(connectionId);
    }
    const transport = sshTransport(connection.transport);
    const entry = existing ?? this.createEntry(orgId, connectionId, transport);
    entry.desiredUp = true;
    this.masters.set(key, entry);
    const inflight = this.establish(entry, connection).finally(() => {
      entry.inflight = null;
    });
    entry.inflight = inflight;
    return inflight;
  }

  async probe(
    orgId: string,
    draft: SshMasterProbeDraft,
    script: string,
    timeoutMs: number,
  ): Promise<HostExecResult> {
    return probeDraft(
      { layout: this.layout, secrets: this.secrets, sshDir: this.sshDir() },
      orgId,
      draft,
      script,
      timeoutMs,
    );
  }

  status(orgId: string, connectionId: string): HostConnectionStatus {
    const entry = this.masters.get(`${orgId}:${connectionId}`);
    if (entry !== undefined) {
      return entry.status;
    }
    return this.connections.findById(orgId, connectionId)?.status ?? { state: 'idle' };
  }

  async close(orgId: string, connectionId: string): Promise<void> {
    const key = `${orgId}:${connectionId}`;
    const entry = this.masters.get(key);
    if (entry === undefined) {
      return;
    }
    entry.desiredUp = false;
    this.stopSupervisor(entry);
    this.masters.delete(key);
    await this.exitMaster(entry.info.controlPath, entry.destination);
    if (this.connections.findById(orgId, connectionId) !== null) {
      this.setStatus(entry, { state: 'idle', checkedAt: new Date().toISOString() });
    }
  }

  subscribe(listener: HostMasterListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async onModuleDestroy(): Promise<void> {
    const entries = [...this.masters.values()];
    this.masters.clear();
    await Promise.allSettled(
      entries.map(async (entry) => {
        this.stopSupervisor(entry);
        await this.exitMaster(entry.info.controlPath, entry.destination);
      }),
    );
  }

  private async establish(
    entry: MasterEntry,
    connection: HostConnectionRecord,
  ): Promise<SshMasterInfo> {
    const transport = sshTransport(connection.transport);
    let tunnel: SshTunnelSpec | undefined;
    try {
      tunnel = this.tunnelFor(connection);
    } catch (error) {
      const failure = toFailure(error, transport);
      this.fail(entry, failure);
      throw failure;
    }
    const wantsTunnel = tunnel !== undefined;
    if (await this.isAlive(entry)) {
      if (entry.tunnel === wantsTunnel) {
        if (entry.status.state !== 'connected') {
          this.setStatus(entry, connectedStatus());
        }
        this.startSupervisor(entry, connection, transport);
        return entry.info;
      }
      await this.exitMaster(entry.info.controlPath, entry.destination);
    }
    rmSync(entry.info.controlPath, { force: true });
    this.setStatus(entry, { state: 'connecting' });
    try {
      const knownHostsPath = await this.trust.knownHostsPath(entry.orgId, entry.connectionId);
      await withMaterializedCredentials(
        { layout: this.layout, secrets: this.secrets },
        entry.orgId,
        transport,
        async (credentials) => {
          const argv = masterArgs({
            controlPath: entry.info.controlPath,
            knownHostsPath,
            destination: entry.destination,
            auth: credentials.auth,
            tunnel,
          });
          const result = await runSshProcess(argv, {
            env: credentials.env,
            timeoutMs: MASTER_TIMEOUT_MS,
          });
          if (result.code !== 0) {
            throw failureFor(transport, result);
          }
        },
      );
    } catch (error) {
      if (error instanceof HostNotFoundException) {
        throw error;
      }
      const failure = toFailure(error, transport);
      this.fail(entry, failure);
      throw failure;
    }
    entry.tunnel = wantsTunnel;
    this.setStatus(entry, connectedStatus());
    this.startSupervisor(entry, connection, transport);
    return entry.info;
  }

  private createEntry(orgId: string, connectionId: string, transport: SshTransport): MasterEntry {
    const controlPath = join(this.sshDir(), `${controlHash(orgId, connectionId)}.sock`);
    return createMasterEntry({ orgId, connectionId, controlPath, transport });
  }

  private tunnelFor(connection: HostConnectionRecord): SshTunnelSpec | undefined {
    const fleet = connection.fleet;
    if (fleet === null || fleet.connectivity !== 'tunnel') {
      return undefined;
    }
    if (fleet.tunnelPort === undefined) {
      throw new HostConnectionException(
        'UNKNOWN',
        'Tunnel connectivity is configured without a tunnel port.',
      );
    }
    return { tunnelPort: fleet.tunnelPort, relayPort: this.relayPort() };
  }

  private relayPort(): number {
    const match = /:(\d{1,5})$/.exec(this.machine.get().listen);
    const port = match === null ? Number.NaN : Number.parseInt(match[1] ?? '', 10);
    return Number.isInteger(port) && port >= 1 && port <= 65535 ? port : DEFAULT_RELAY_PORT;
  }

  private startSupervisor(
    entry: MasterEntry,
    connection: HostConnectionRecord,
    transport: SshTransport,
  ): void {
    this.stopSupervisor(entry);
    if (connection.fleet?.connectivity !== 'tunnel') {
      return;
    }
    entry.backoffMs = BACKOFF_MIN_MS;
    entry.supervisor = setInterval(() => {
      void this.supervise(entry);
    }, SUPERVISOR_INTERVAL_MS);
    entry.supervisor.unref?.();
    this.logger.debug(
      { orgId: entry.orgId, connectionId: entry.connectionId, host: transport.host },
      'ssh tunnel supervisor started',
    );
  }

  private stopSupervisor(entry: MasterEntry): void {
    if (entry.supervisor !== null) {
      clearInterval(entry.supervisor);
      entry.supervisor = null;
    }
    if (entry.repair !== null) {
      clearTimeout(entry.repair);
      entry.repair = null;
    }
  }

  private async supervise(entry: MasterEntry): Promise<void> {
    if (!entry.desiredUp || entry.inflight !== null || entry.repair !== null) {
      return;
    }
    if (await this.isAlive(entry)) {
      entry.backoffMs = BACKOFF_MIN_MS;
      return;
    }
    const delay = entry.backoffMs;
    entry.backoffMs = Math.min(BACKOFF_MAX_MS, entry.backoffMs * 2);
    entry.repair = setTimeout(() => {
      entry.repair = null;
      void this.repair(entry);
    }, delay);
    entry.repair.unref?.();
  }

  private async repair(entry: MasterEntry): Promise<void> {
    if (!entry.desiredUp || !this.masters.has(entry.key)) {
      return;
    }
    try {
      await this.ensure(entry.orgId, entry.connectionId);
    } catch {}
  }

  private async isAlive(entry: MasterEntry): Promise<boolean> {
    const result = await runSshProcess(
      masterControlArgs(entry.info.controlPath, entry.destination, 'check'),
      { timeoutMs: CONTROL_TIMEOUT_MS },
    );
    return result.code === 0;
  }

  private async exitMaster(controlPath: string, destination: SshDestination): Promise<void> {
    await runSshProcess(masterControlArgs(controlPath, destination, 'exit'), {
      timeoutMs: CONTROL_TIMEOUT_MS,
    });
  }

  private fail(entry: MasterEntry, failure: HostConnectionException): void {
    this.logger.warn(
      {
        orgId: entry.orgId,
        connectionId: entry.connectionId,
        code: failure.code,
        message: sanitizeSshText(failure.message),
      },
      'ssh master connection failed',
    );
    this.setStatus(entry, {
      state: 'error',
      code: failure.code,
      message: failure.message,
      checkedAt: new Date().toISOString(),
    });
  }

  private setStatus(entry: MasterEntry, status: HostConnectionStatus): void {
    entry.status = status;
    this.connections.setStatus(entry.orgId, entry.connectionId, status);
    for (const listener of [...this.listeners]) {
      try {
        listener(entry.orgId, entry.connectionId, status);
      } catch {}
    }
    this.events.emitHostsChanged(entry.orgId);
  }

  private sshDir(): string {
    const dir = join(this.layout.ensureRunDir(), 'ssh');
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    chmodSync(dir, 0o700);
    return dir;
  }
}
