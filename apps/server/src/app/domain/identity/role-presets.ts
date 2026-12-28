import type { Capability } from './capability.ts';

export type OrgRole = 'owner' | 'admin' | 'operator' | 'viewer';

const OWNER: Capability[] = [
  'org.read',
  'org.update',
  'org.delete',
  'member.read',
  'member.invite',
  'member.manage',
  'fleet.read',
  'fleet.invite',
  'fleet.manage',
  'desk.read',
  'desk.write',
  'run.start',
  'run.cancel',
  'source.read',
  'source.write',
  'secret.read',
  'secret.write',
  'terminal.open',
  'terminal.open:ro',
  'agent.manage',
  'schedule.manage',
];

const ADMIN: Capability[] = [
  'org.read',
  'org.update',
  'member.read',
  'member.invite',
  'member.manage',
  'fleet.read',
  'fleet.invite',
  'fleet.manage',
  'desk.read',
  'desk.write',
  'run.start',
  'run.cancel',
  'source.read',
  'source.write',
  'secret.read',
  'secret.write',
  'terminal.open',
  'terminal.open:ro',
  'agent.manage',
  'schedule.manage',
];

const OPERATOR: Capability[] = [
  'org.read',
  'fleet.read',
  'desk.read',
  'desk.write',
  'run.start',
  'run.cancel',
  'source.read',
  'source.write',
  'terminal.open',
  'terminal.open:ro',
  'agent.manage',
  'schedule.manage',
];

const VIEWER: Capability[] = ['org.read', 'desk.read', 'source.read', 'terminal.open:ro'];

export const ROLE_PRESETS: Record<OrgRole, Capability[]> = {
  owner: OWNER,
  admin: ADMIN,
  operator: OPERATOR,
  viewer: VIEWER,
};

export type AccountRole = OrgRole | 'custom';

const ROLE_ORDER: readonly OrgRole[] = ['owner', 'admin', 'operator', 'viewer'];

export function roleFromCapabilities(capabilities: string[]): AccountRole {
  // host.promote is derived from user.isHostAdmin rather than org role presets.
  const present = new Set(capabilities.filter((capability) => capability !== 'host.promote'));
  for (const role of ROLE_ORDER) {
    const preset = ROLE_PRESETS[role];
    if (preset.length === present.size && preset.every((capability) => present.has(capability))) {
      return role;
    }
  }
  return 'custom';
}
