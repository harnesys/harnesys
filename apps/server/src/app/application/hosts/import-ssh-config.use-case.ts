import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { ForbiddenException, Injectable } from '@harnesys/brix';
import type { ImportedSshHost } from '@harnesys/contracts';
import { NotRelayOrgException } from '../../domain/fleet/fleet.error.ts';
import { parseSshConfig } from '../../domain/host/ssh-config.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNotFoundException } from '../../domain/org/org.error.ts';

export interface ImportSshConfigInput {
  principal: Principal;
  orgId: string;
}

@Injectable()
export class ImportSshConfigUseCase {
  constructor(private readonly store: OrgMachineStore) {}

  execute(input: ImportSshConfigInput): ImportedSshHost[] {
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
    const home = homedir();
    const content = readTextFile(join(home, '.ssh', 'config'));
    if (content === null) {
      return [];
    }
    return parseSshConfig(content, {
      homeDir: home,
      readFile: readTextFile,
      followInclude: true,
    });
  }
}

function readTextFile(path: string): string | null {
  try {
    return readFileSync(path, 'utf8');
  } catch {
    return null;
  }
}
