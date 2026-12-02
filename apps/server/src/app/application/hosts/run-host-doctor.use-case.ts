import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { DoctorCheck, HostDoctorReport, HostFacts } from '@harnesys/contracts';
import { APP_VERSION } from '../../../const.ts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import {
  type ReleaseAssetProbe,
  type ReleaseAssetTarget,
  releaseAssetCheck,
  releaseAssetTarget,
} from '../../domain/host/doctor-checks.ts';
import { parseDoctorOutput } from '../../domain/host/doctor-parser.ts';
import { buildDoctorScript } from '../../domain/host/doctor-script.ts';
import { HostConnectionException, HostNotFoundException } from '../../domain/host/host.error.ts';
import { HostConnectionRepositoryPort } from '../../domain/host/host-connection-repository.port.ts';
import { HostEventsPort } from '../../domain/host/host-events.port.ts';
import { HostExecPort } from '../../domain/host/host-exec.port.ts';
import { SftpPort } from '../../domain/host/sftp.port.ts';
import { classifySshError, sanitizeSshText } from '../../domain/host/ssh-error.ts';
import { SshMasterPort } from '../../domain/host/ssh-master.port.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { listenPortOf, relayUrlHint } from '../fleet/relay-url-hint.ts';
import { parseHostFacts } from './test-host-connection.use-case.ts';

const DOCTOR_TIMEOUT_MS = 30_000;
const RELEASE_TIMEOUT_MS = 5_000;
const DETAIL_LIMIT = 300;

export interface RunHostDoctorInput {
  principal: Principal;
  orgId: string;
  hostId: string;
}

@Injectable()
export class RunHostDoctorUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly machineConfig: MachineConfigPort,
    private readonly connections: HostConnectionRepositoryPort,
    private readonly master: SshMasterPort,
    private readonly exec: HostExecPort,
    private readonly sftp: SftpPort,
    private readonly events: HostEventsPort,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: RunHostDoctorInput): Promise<HostDoctorReport> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const connection = await this.connections.findById(input.orgId, input.hostId);
    if (connection === null) {
      throw new HostNotFoundException(input.hostId);
    }
    const machine = this.machineConfig.get();
    const relayUrl = relayUrlHint(machine, listenPortOf(machine));
    try {
      await this.master.ensure(input.orgId, input.hostId);
    } catch (error) {
      throw connectionFailure(error);
    }
    const result = await this.exec.run(input.orgId, input.hostId, {
      script: buildDoctorScript(relayUrl),
      timeoutMs: DOCTOR_TIMEOUT_MS,
    });
    if (result.code !== 0) {
      const detail = sanitizeSshText(result.stderr.trim()).slice(0, DETAIL_LIMIT);
      throw new HostConnectionException(
        classifySshError(result.stderr, result.code),
        `The doctor script failed on ${connection.transport.host}: ${detail || `exit ${result.code}`}`,
      );
    }
    const collectedAt = new Date().toISOString();
    const facts = parseDoctorFacts(result.stdout, collectedAt);
    if (facts === null) {
      throw new HostConnectionException(
        'UNKNOWN',
        `The host ${connection.transport.host} did not return the expected system information.`,
      );
    }
    const checks = parseDoctorOutput(result.stdout, { appVersion: APP_VERSION, relayUrl });
    const sftp = await this.sftpCheck(input.orgId, input.hostId);
    const release = await this.releaseCheck(facts);
    const report: HostDoctorReport = {
      collectedAt,
      checks: [...checks.map((check) => (check.id === 'sftp' ? sftp : check)), release],
      facts,
    };
    await this.connections.setFacts(input.orgId, input.hostId, facts);
    this.events.emitHostsChanged(input.orgId);
    await this.audit.append(
      input.orgId,
      orgAuditRow(collectedAt, {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.doctor',
        resource: input.hostId,
        result: 'ok',
      }),
    );
    return report;
  }

  private async sftpCheck(orgId: string, hostId: string): Promise<DoctorCheck> {
    try {
      const session = await this.sftp.open(orgId, hostId);
      await session.close().catch(() => undefined);
      return {
        id: 'sftp',
        label: 'SFTP subsystem',
        status: 'ok',
        detail: 'The relay opened an SFTP session for remote file access.',
      };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'SFTP is unavailable.';
      return {
        id: 'sftp',
        label: 'SFTP subsystem',
        status: 'warn',
        detail: sanitizeSshText(message).slice(0, DETAIL_LIMIT),
      };
    }
  }

  private async releaseCheck(facts: HostFacts): Promise<DoctorCheck> {
    const target = releaseAssetTarget(APP_VERSION, facts.os, facts.arch);
    if (target === null) {
      return {
        id: 'release-asset',
        label: 'Release asset',
        status: 'info',
        detail: `No release asset is published for ${facts.os}/${facts.arch}.`,
      };
    }
    return releaseAssetCheck(await probeReleaseAsset(target));
  }
}

export function parseDoctorFacts(output: string, collectedAt: string): HostFacts | null {
  return parseHostFacts(output, collectedAt);
}

async function probeReleaseAsset(target: ReleaseAssetTarget): Promise<ReleaseAssetProbe> {
  try {
    const response = await fetch(target.url, {
      method: 'HEAD',
      redirect: 'manual',
      signal: AbortSignal.timeout(RELEASE_TIMEOUT_MS),
    });
    if (response.status === 200 || response.status === 302) {
      return { target, version: APP_VERSION, state: 'available' };
    }
    if (response.status === 404) {
      return { target, version: APP_VERSION, state: 'missing' };
    }
    return {
      target,
      version: APP_VERSION,
      state: 'unknown',
      responseStatus: response.status,
    };
  } catch {
    return { target, version: APP_VERSION, state: 'unknown' };
  }
}

function connectionFailure(error: unknown): HostConnectionException {
  if (error instanceof HostConnectionException) {
    return error;
  }
  const message = error instanceof Error ? error.message : 'The SSH connection failed.';
  return new HostConnectionException(
    classifySshError(message, null),
    sanitizeSshText(message).slice(0, DETAIL_LIMIT),
  );
}
