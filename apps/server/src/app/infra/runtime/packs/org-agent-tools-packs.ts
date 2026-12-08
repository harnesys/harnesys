import type { PackAssignment } from 'harnesys';
import { indexPackInventory, isOn, packsForTools } from 'harnesys';
import { ToolPackResolverPort } from '../../../domain/agent/tool-pack-resolver.port.ts';
import type { PackInventoryDeps } from './pack-inventory.ts';
import { packInventoryOf } from './pack-inventory.ts';

function ownerDisabled(
  tool: string,
  owners: Map<string, string[]>,
  declarations: Record<string, PackAssignment>,
): boolean {
  const owner = owners.get(tool)?.[0];
  if (owner === undefined) {
    return false;
  }
  const declared = declarations[owner];
  return declared !== undefined && !isOn(declared);
}

export async function resolveToolsPacks(
  tools: readonly string[],
  deps: PackInventoryDeps,
  declarations: Record<string, PackAssignment>,
): Promise<Record<string, PackAssignment>> {
  const index = indexPackInventory(await packInventoryOf(deps));
  const resolved = packsForTools(tools, index);
  if ('error' in resolved) {
    throw new Error(resolved.error);
  }
  const blocked = tools.filter((tool) => ownerDisabled(tool, index.owners, declarations));
  if (blocked.length > 0) {
    throw new Error(
      `tools are disabled for this agent by the owner: ${blocked.join(', ')}; ` +
        'ask the owner to enable them here or pick other names from tools_catalog',
    );
  }
  const packs: Record<string, PackAssignment> = { ...declarations };
  for (const pack of Object.keys(resolved.packs)) {
    packs[pack] = true;
  }
  return packs;
}

export async function blockedToolsForAgent(
  tools: readonly string[],
  deps: PackInventoryDeps,
  declarations: Record<string, PackAssignment>,
): Promise<string[]> {
  const index = indexPackInventory(await packInventoryOf(deps));
  return tools.filter((tool) => {
    const owner = index.owners.get(tool)?.[0];
    if (owner === undefined) {
      return false;
    }
    const declared = declarations[owner];
    return declared === undefined || !isOn(declared);
  });
}

export class ToolPackResolverAdapter extends ToolPackResolverPort {
  constructor(private readonly deps: PackInventoryDeps) {
    super();
  }

  override async resolve(
    tools: readonly string[],
    declarations: Record<string, PackAssignment>,
  ): Promise<Record<string, PackAssignment>> {
    return await resolveToolsPacks(tools, this.deps, declarations);
  }

  override async blockedTools(
    tools: readonly string[],
    declarations: Record<string, PackAssignment>,
  ): Promise<string[]> {
    return await blockedToolsForAgent(tools, this.deps, declarations);
  }
}
