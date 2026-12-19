import { ForbiddenException, Injectable, ValidationException } from '@harnesys/brix';
import {
  ENTITY_COLOR_NAMES,
  type EntityColorOrHex,
  EntityColorOrHexSchema,
  type MachineOrgEntry,
} from '@harnesys/contracts';
import { authorize } from '../../domain/identity/authorize.ts';
import { type Principal } from '../../domain/identity/principal.ts';
import { OrgMachineStore } from '../../domain/machine/org-machine-store.port.ts';
import { OrgNameRequiredException, OrgNotFoundException } from '../../domain/org/org.error.ts';
import { OrgDbPort } from '../../domain/org/org-db.port.ts';

export interface UpdateOrgInput {
  orgId: string;
  principal: Principal;
  name?: string;
  description?: string;
  color?: EntityColorOrHex | null;
}

@Injectable()
export class UpdateOrgUseCase {
  constructor(
    private readonly store: OrgMachineStore,
    private readonly orgDb: OrgDbPort,
  ) {}

  async execute(input: UpdateOrgInput): Promise<MachineOrgEntry> {
    if (!authorize(input.principal, 'org.update', { orgId: input.orgId })) {
      throw new ForbiddenException('org.update capability is required');
    }
    const existing = this.store.get(input.orgId);
    if (!existing) {
      throw new OrgNotFoundException(input.orgId);
    }
    let name = existing.name;
    if (input.name !== undefined) {
      name = input.name.trim();
      if (!name) {
        throw new OrgNameRequiredException();
      }
    }
    const description =
      input.description !== undefined ? input.description.slice(0, 500) : existing.description;
    if (
      input.color !== undefined &&
      input.color !== null &&
      !EntityColorOrHexSchema.safeParse(input.color).success
    ) {
      throw new ValidationException(
        `color must be one of ${ENTITY_COLOR_NAMES.join(', ')} or a #rrggbb hex`,
      );
    }
    const entry: MachineOrgEntry = {
      ...existing,
      name,
      description,
      ...(input.color !== undefined ? { color: input.color } : {}),
    };
    if (existing.role === 'relay' && name !== existing.name) {
      await this.orgDb.rename(input.orgId, name);
    }
    this.store.upsert(entry);
    return entry;
  }
}
