import { execFile } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { ValidationException } from '@harnesys/brix';
import type { EntityColorOrHex, MachineOrgEntry, PromoteAcceptResponse } from '@harnesys/contracts';
import { PromoteIdentitySliceResponseSchema } from '@harnesys/contracts';
import { PromoteInvalidException } from '../../domain/fleet/fleet.error.ts';
import { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import type {
  MembershipRecord,
  MembershipRepository,
} from '../../domain/identity/membership-repository.port.ts';
import type { SessionStore } from '../../domain/identity/session-store.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import type { UserRepository } from '../../domain/identity/user-repository.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import type { OrgBackupSourceEntry } from '../../domain/machine/org-data-pack.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

const execFileAsync = promisify(execFile);

interface PromotePackManifest {
  version: number;
  originHostId: string;
  originDataDir: string;
  sources: OrgBackupSourceEntry[];
}

export interface IdentitySliceUser {
  id: string;
  login: string;
  name: string;
  avatar: string | null;
  color: EntityColorOrHex | null;
  passwordHash: string;
  createdAt: string;
  updatedAt: string;
  isHostAdmin?: boolean;
}

export interface IdentitySlice {
  users: IdentitySliceUser[];
  memberships: MembershipRecord[];
}

export function normalizeRelayUrl(raw: string): string {
  const trimmed = raw.trim().replace(/\/+$/, '');
  try {
    const parsed = new URL(trimmed);
    const pathname = parsed.pathname.replace(/\/+$/, '');
    return `${parsed.protocol}//${parsed.host}${pathname}`;
  } catch {
    return trimmed;
  }
}

export async function applyIdentitySlice(
  deps: {
    users: UserRepository;
    memberships: MembershipRepository;
    identitySessions: SessionStore;
  },
  orgId: string,
  slice: IdentitySlice,
): Promise<void> {
  for (const membership of slice.memberships) {
    if (membership.orgId !== orgId) {
      throw new ValidationException(
        `identity slice contains membership for foreign org ${membership.orgId}`,
      );
    }
  }
  for (const user of slice.users) {
    const existing = await deps.users.findById(user.id);
    await deps.users.upsertSync({
      id: user.id,
      login: user.login,
      name: user.name,
      avatar: user.avatar,
      color: user.color,
      passwordHash: existing ? existing.passwordHash : user.passwordHash,
      isHostAdmin: existing ? existing.isHostAdmin : false,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    });
    await deps.identitySessions.revokeUserFamilies(user.id, new Date().toISOString(), 'promote');
  }
  for (const membership of slice.memberships) {
    await deps.memberships.upsertSync(membership);
  }
}

export async function fetchAndApplyIdentitySlice(
  deps: {
    users: UserRepository;
    memberships: MembershipRepository;
    identitySessions: SessionStore;
  },
  orgId: string,
  sourceRelayUrl: string,
  promoteToken: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `${sourceRelayUrl}/api/fleet/promote/${encodeURIComponent(promoteToken)}/identity-slice`,
      { method: 'GET', signal: AbortSignal.timeout(60_000) },
    );
  } catch {
    throw new ValidationException('identity slice transfer failed: source relay not reachable');
  }
  if (!response.ok) {
    throw new PromoteInvalidException();
  }
  const slice = PromoteIdentitySliceResponseSchema.parse(await response.json());
  await applyIdentitySlice(deps, orgId, slice);
}

export function shouldImportDataArchive(status: number): boolean {
  return status === 200;
}

export interface PromoteTransferInput {
  orgId: string;
  sourceRelayUrl: string;
  promoteToken: string;
}

export interface PromoteTransferDeps {
  nodes: NodeRepository;
  identities: NodeIdentityStore;
  store: OrgMachineStore;
  machineConfig: MachineConfigPort;
  dataPack: OrgDataPackPort;
  keys: TicketKeyStore;
}

export async function acceptPostgresPromotion(
  deps: PromoteTransferDeps,
  input: PromoteTransferInput,
  entry: MachineOrgEntry,
): Promise<PromoteAcceptResponse> {
  const sourceRelayUrl = input.sourceRelayUrl.trim().replace(/\/+$/, '');
  const self = deps.machineConfig.get();
  const target = await readPromotionTarget(deps.nodes, input.orgId, self.id, sourceRelayUrl);
  if (target === null || target.role !== 'relay') {
    throw new PromoteInvalidException();
  }
  await importPromoteDataArchive(deps, input.orgId, sourceRelayUrl, input.promoteToken);
  const ticketKey = await deps.keys.rotate(input.orgId);
  const orgName = (await deps.nodes.readOrgName(input.orgId)) ?? entry.name;
  deps.identities.remove(input.orgId);
  deps.store.upsert({
    orgId: input.orgId,
    name: orgName,
    description: entry.description ?? '',
    role: 'relay',
    relayUrl: null,
  });
  await notifyPromoteComplete(sourceRelayUrl, input.promoteToken, ticketKey);
  return { ok: true, orgId: input.orgId, role: 'relay' };
}

async function readPromotionTarget(
  nodes: NodeRepository,
  orgId: string,
  nodeId: string,
  sourceRelayUrl: string,
): Promise<{ role: 'relay' | 'worker' } | null> {
  try {
    return await nodes.findById(orgId, nodeId);
  } catch {
    throw new ValidationException(
      `target cannot reach the shared Postgres database for ${sourceRelayUrl}`,
    );
  }
}

export async function importPromoteDataArchive(
  deps: Pick<PromoteTransferDeps, 'dataPack'>,
  orgId: string,
  sourceRelayUrl: string,
  promoteToken: string,
): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `${sourceRelayUrl}/api/fleet/promote/${encodeURIComponent(promoteToken)}/org-data.tgz`,
      { method: 'GET', signal: AbortSignal.timeout(300_000) },
    );
  } catch {
    return;
  }
  if (!shouldImportDataArchive(response.status)) {
    return;
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const dir = mkdtempSync(join(tmpdir(), 'harnesys-promote-'));
  const archivePath = join(dir, 'org-data.tgz');
  try {
    writeFileSync(archivePath, bytes);
    const manifest = await readPackManifest(archivePath);
    await deps.dataPack.unpack({
      orgId,
      archivePath,
      sources: manifest.sources,
      originDataDir: manifest.originDataDir,
      originHostId: manifest.originHostId,
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function readPackManifest(archivePath: string): Promise<PromotePackManifest> {
  try {
    const { stdout } = await execFileAsync('tar', ['-xOzf', archivePath, 'manifest.json']);
    const parsed: unknown = JSON.parse(stdout);
    if (typeof parsed !== 'object' || parsed === null) {
      throw new ValidationException('promote data pack manifest is invalid');
    }
    const manifest = parsed as Partial<PromotePackManifest>;
    if (
      typeof manifest.version !== 'number' ||
      typeof manifest.originHostId !== 'string' ||
      typeof manifest.originDataDir !== 'string' ||
      !Array.isArray(manifest.sources)
    ) {
      throw new ValidationException('promote data pack manifest is incomplete');
    }
    return manifest as PromotePackManifest;
  } catch (error) {
    if (error instanceof ValidationException) {
      throw error;
    }
    return { version: 2, originHostId: '', originDataDir: '', sources: [] };
  }
}

export async function notifyPromoteComplete(
  sourceRelayUrl: string,
  promoteToken: string,
  ticketKey: string,
): Promise<void> {
  let completeResponse: Response;
  try {
    completeResponse = await fetch(`${sourceRelayUrl}/api/fleet/promote/complete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ promoteToken, ticketKey }),
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new ValidationException('promote complete callback failed');
  }
  if (!completeResponse.ok) {
    throw new ValidationException(`promote complete failed: HTTP ${completeResponse.status}`);
  }
}
