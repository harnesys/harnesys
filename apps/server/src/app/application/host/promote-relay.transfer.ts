import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ValidationException } from '@harnesys/brix';
import type { MachineOrgEntry, PromoteAcceptResponse } from '@harnesys/contracts';
import { PromoteInvalidException } from '../../domain/fleet/fleet.error.ts';
import { NodeIdentityStore } from '../../domain/fleet/node-identity-store.port.ts';
import { NodeRepository } from '../../domain/fleet/node-repository.port.ts';
import { TicketKeyStore } from '../../domain/identity/ticket-key-store.port.ts';
import { MachineConfigPort } from '../../domain/machine/machine-config.port.ts';
import { OrgDataPackPort } from '../../domain/machine/org-data-pack.port.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';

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
    await deps.dataPack.unpack(orgId, archivePath);
  } finally {
    rmSync(dir, { recursive: true, force: true });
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
