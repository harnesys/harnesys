import { definePack } from '../../domain/pack.ts';
import type { OrgAdminPort } from '../../ports/org-admin.ts';
import { createOrgAgentTools } from './create-org-agent-tools.ts';
import { createOrgEscalationTools } from './create-org-escalation-tools.ts';
import { createOrgMemberTools } from './create-org-member-tools.ts';
import { createOrgTeamTools } from './create-org-team-tools.ts';
import { createOrgUnitTools } from './create-org-unit-tools.ts';
import { ROOT_TRUST_NOTE } from './shared.ts';

export interface OrgAdminCapabilityPorts {
  admin: OrgAdminPort;
}

const TOOLS = [
  [
    'org_unit',
    'Manage org units, memberships and primary units by action (create/update/delete/chain/member_add/member_update/member_remove/actor_primary_unit_set); delete requires confirm=true.',
  ],
  [
    'org_member',
    'Manage org people by action (list/update/remove); remove requires confirm=true and acknowledge=true on impact.',
  ],
  ['org_agent_owner_set', 'Set or clear an agent accountable owner.'],
  ['org_board_unit_set', 'Set or clear a board owning unit.'],
  [
    'org_escalation_policy',
    'Manage org and unit escalation policies by action (list/create/update/delete/preview) and read the escalation audit trail (events); delete requires confirm=true.',
  ],
  [
    'org_team_bootstrap',
    'Bootstrap units, agents, one board and unit-scoped escalation policies in one idempotent transaction; shapes in the org-admin skill team-bootstrap reference.',
  ],
] as const;

export const orgAdminCapability = definePack<OrgAdminCapabilityPorts, Record<string, unknown>>({
  name: 'org-admin',
  version: '1.0.0',
  description:
    'Root-level organization administration: units, people, owners, boards and escalation',
  icon: 'agents',
  meta: {
    tools: TOOLS.map(([name, description]) => ({ name, description })),
    skills: [],
    hasSettings: false,
  },
  create: (ctx) => ({
    tools: [
      ...createOrgUnitTools({ admin: ctx.ports.admin, resolveScope: () => ctx.scope }),
      ...createOrgMemberTools({ admin: ctx.ports.admin, resolveScope: () => ctx.scope }),
      ...createOrgAgentTools({ admin: ctx.ports.admin, resolveScope: () => ctx.scope }),
      ...createOrgEscalationTools({ admin: ctx.ports.admin, resolveScope: () => ctx.scope }),
      ...createOrgTeamTools({ admin: ctx.ports.admin, resolveScope: () => ctx.scope }),
    ],
    instructions: ROOT_TRUST_NOTE,
  }),
});
