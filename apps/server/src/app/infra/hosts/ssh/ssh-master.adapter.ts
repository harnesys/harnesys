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
import { masterControlArgs, type SshDestination, type SshTunnelSpec } from './ssh-argv.ts';
import { sshTransport, toFailure } from './ssh-failure.ts';
import {
  BACKOFF_MAX_MS,
  BACKOFF_MIN_MS,
  connectedStatus,
  controlHash,
  createMasterEntry,
  type MasterEntry,
} from './ssh-master-entry.ts';
import { runMasterHandshake } from './ssh-master-handshake.ts';
import { masterRelayPort, masterTunnelFor } from './ssh-master-tunnel.ts';
import { probeDraft } from './ssh-probe.ts';
import { runSshProcess } from './ssh-process.ts';

const CONTROL_TIMEOUT_MS = 5_000;
const SUPERVISOR_INTERVAL_MS = 20_000;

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
    const connection = await this.connections.findById(orgId, connectionId);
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

  async status(orgId: string, connectionId: string): Promise<HostConnectionStatus> {
    const entry = this.masters.get(`${orgId}:${connectionId}`);
    if (entry !== undefined) {
      return entry.status;
    }
    return (await this.connections.findById(orgId, connectionId))?.status ?? { state: 'idle' };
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
    if (entry.inflight !== null) {
      await entry.inflight.catch(() => undefined);
    }
    await this.exitMaster(entry.info.controlPath, entry.destination);
    if ((await this.connections.findById(orgId, connectionId)) !== null) {
      await this.setStatus(entry, { state: 'idle', checkedAt: new Date().toISOString() });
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

  private isCurrent(entry: MasterEntry): boolean {
    return entry.desiredUp && this.masters.get(entry.key) === entry;
  }

  private closedConnection(): HostConnectionException {
    return new HostConnectionException('UNREACHABLE', 'The connection was closed.');
  }

  private async establish(
    entry: MasterEntry,
    connection: HostConnectionRecord,
  ): Promise<SshMasterInfo> {
    if (!this.isCurrent(entry)) {
      throw this.closedConnection();
    }
    const transport = sshTransport(connection.transport);
    let tunnel: SshTunnelSpec | undefined;
    try {
      tunnel = masterTunnelFor(connection, masterRelayPort(this.machine.get().listen));
    } catch (error) {
      const failure = toFailure(error, transport);
      await this.fail(entry, failure);
      throw failure;
    }
    const wantsTunnel = tunnel !== undefined;
    const reused = await this.reuseAliveMaster(entry, connection, transport, wantsTunnel);
    if (reused !== null) {
      return reused;
    }
    rmSync(entry.info.controlPath, { force: true });
    await this.setStatus(entry, { state: 'connecting' });
    try {
      await runMasterHandshake(
        { layout: this.layout, secrets: this.secrets, trust: this.trust },
        entry,
        transport,
        tunnel,
      );
    } catch (error) {
      if (error instanceof HostNotFoundException) {
        throw error;
      }
      if (!this.isCurrent(entry)) {
        throw error;
      }
      const failure = toFailure(error, transport);
      await this.fail(entry, failure);
      throw failure;
    }
    if (!this.isCurrent(entry)) {
      await this.exitMaster(entry.info.controlPath, entry.destination).catch(() => undefined);
      throw this.closedConnection();
    }
    entry.tunnel = wantsTunnel;
    await this.setStatus(entry, connectedStatus());
    this.startSupervisor(entry, connection, transport);
    return entry.info;
  }

  private async reuseAliveMaster(
    entry: MasterEntry,
    connection: HostConnectionRecord,
    transport: SshTransport,
    wantsTunnel: boolean,
  ): Promise<SshMasterInfo | null> {
    if (!(await this.isAlive(entry))) {
      return null;
    }
    if (!this.isCurrent(entry)) {
      throw this.closedConnection();
    }
    if (entry.tunnel !== wantsTunnel) {
      await this.exitMaster(entry.info.controlPath, entry.destination);
      return null;
    }
    if (entry.status.state !== 'connected') {
      await this.setStatus(entry, connectedStatus());
    }
    this.startSupervisor(entry, connection, transport);
    return entry.info;
  }

  private createEntry(orgId: string, connectionId: string, transport: SshTransport): MasterEntry {
    const controlPath = join(this.sshDir(), `${controlHash(orgId, connectionId)}.sock`);
    return createMasterEntry({ orgId, connectionId, controlPath, transport });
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

  private async fail(entry: MasterEntry, failure: HostConnectionException): Promise<void> {
    this.logger.warn(
      {
        orgId: entry.orgId,
        connectionId: entry.connectionId,
        code: failure.code,
        message: sanitizeSshText(failure.message),
      },
      'ssh master connection failed',
    );
    await this.setStatus(entry, {
      state: 'error',
      code: failure.code,
      message: failure.message,
      checkedAt: new Date().toISOString(),
    });
  }

  private async setStatus(entry: MasterEntry, status: HostConnectionStatus): Promise<void> {
    entry.status = status;
    await this.connections.setStatus(entry.orgId, entry.connectionId, status);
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
