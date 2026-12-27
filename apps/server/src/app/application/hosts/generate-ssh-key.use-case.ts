import { chmodSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { GenerateHostKeyResult } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { OrgAudit } from '../../domain/fleet/org-audit.port.ts';
import { HostConnectionException } from '../../domain/host/host.error.ts';
import { sanitizeSshText } from '../../domain/host/ssh-error.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';
import { VaultValidationException } from '../../domain/secret/secret.error.ts';
import { isValidVaultName, secretRef } from '../../domain/secret/vault-keys.ts';
import { orgAuditRow } from '../fleet/org-audit-row.ts';
import { PutVaultEntryUseCase } from '../vault/put-vault-entry.use-case.ts';

const KEY_NAME_TAIL = '_pub';

export interface GenerateSshKeyInput {
  principal: Principal;
  orgId: string;
  name: string;
  comment?: string;
}

@Injectable()
export class GenerateSshKeyUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly vault: PutVaultEntryUseCase,
    private readonly audit: OrgAudit,
  ) {}

  async execute(input: GenerateSshKeyInput): Promise<GenerateHostKeyResult> {
    if (!authorize(input.principal, 'fleet.manage', { orgId: input.orgId })) {
      throw new ForbiddenException('fleet.manage capability is required');
    }
    if (!authorize(input.principal, 'secret.write', { orgId: input.orgId })) {
      throw new ForbiddenException('secret.write capability is required');
    }
    const entry = this.store.get(input.orgId);
    if (!entry) {
      throw new OrgNotFoundException(input.orgId);
    }
    if (entry.role !== 'relay') {
      throw new NotRelayOrgException(input.orgId);
    }
    const name = input.name.trim();
    if (!isValidVaultName(name) || !isValidVaultName(`${name}${KEY_NAME_TAIL}`)) {
      throw new VaultValidationException(
        'name must be 1-59 chars: start with a letter, then alnum, _ or -',
      );
    }
    const { privateKey, publicKey } = await createKeyPair(input.comment ?? name);
    await this.vault.execute({
      principal: input.principal,
      orgId: input.orgId,
      name,
      kind: 'secret',
      value: privateKey,
    });
    await this.vault.execute({
      principal: input.principal,
      orgId: input.orgId,
      name: `${name}${KEY_NAME_TAIL}`,
      kind: 'variable',
      value: publicKey,
    });
    await this.audit.append(
      input.orgId,
      orgAuditRow(new Date().toISOString(), {
        actorKind: input.principal.kind,
        actorId: input.principal.kind === 'user' ? input.principal.userId : input.principal.nodeId,
        viaNodeId: null,
        action: 'host.key-generated',
        resource: secretRef(name),
        result: 'ok',
      }),
    );
    return { secretRef: secretRef(name), publicKey };
  }
}

interface GeneratedKeyPair {
  privateKey: string;
  publicKey: string;
}

async function createKeyPair(comment: string): Promise<GeneratedKeyPair> {
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-ssh-key-'));
  chmodSync(dir, 0o700);
  const keyPath = join(dir, 'id_ed25519');
  try {
    await runKeygen(keyPath, comment);
    const privateKey = readFileSync(keyPath, 'utf8');
    const publicKey = readFileSync(`${keyPath}.pub`, 'utf8').trim();
    if (privateKey === '' || publicKey === '') {
      throw new HostConnectionException(
        'KEY_INVALID',
        'ssh-keygen did not produce a usable key pair.',
      );
    }
    return { privateKey, publicKey };
  } finally {
    rmSync(keyPath, { force: true });
    rmSync(`${keyPath}.pub`, { force: true });
    rmSync(dir, { recursive: true, force: true });
  }
}

async function runKeygen(keyPath: string, comment: string): Promise<void> {
  try {
    const proc = Bun.spawn(
      ['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-C', comment, '-f', keyPath],
      { stdout: 'ignore', stderr: 'pipe' },
    );
    const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()]);
    if (code !== 0) {
      throw new HostConnectionException(
        'KEY_INVALID',
        `ssh-keygen failed: ${sanitizeSshText(stderr.trim()) || `exit ${code}`}`,
      );
    }
  } catch (error) {
    if (error instanceof HostConnectionException) {
      throw error;
    }
    throw new HostConnectionException(
      'SSH_BINARY_MISSING',
      'ssh-keygen is not installed on this machine.',
    );
  }
}
