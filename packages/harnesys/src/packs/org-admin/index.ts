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
  ['org_unit_create', 'Create a unit with optional parent and lead.'],
  ['org_unit_update', 'Patch a unit name, kind, description, parent or lead.'],
  ['org_unit_delete', 'Delete a leaf unit; requires confirm=true.'],
  ['org_unit_member_add', 'Add an actor to a unit with role and primary flag.'],
  ['org_unit_member_update', 'Change a unit member role or primary flag.'],
  ['org_unit_member_remove', 'Remove one unit membership; lead removal runs deputy promotion.'],
  ['org_unit_chain', 'Read the accountable or any reporting chain from a unit.'],
  ['org_actor_primary_unit_set', 'Set or clear an actor primary unit.'],
  ['org_member_list', 'List people with capabilities and derived role.'],
  ['org_member_update', 'Replace a person role preset or capability set.'],
  [
    'org_member_remove',
    'Remove a person from the org; requires confirm=true, acknowledge=true on impact.',
  ],
  ['org_agent_owner_set', 'Set or clear an agent accountable owner.'],
  ['org_board_unit_set', 'Set or clear a board owning unit.'],
  ['org_escalation_policy_list', 'List org and unit escalation policies.'],
  ['org_escalation_policy_create', 'Create one escalation policy for an event and scope.'],
  ['org_escalation_policy_update', 'Edit a policy name, enabled flag or steps.'],
  ['org_escalation_policy_delete', 'Delete a policy; requires confirm=true.'],
  [
    'org_escalation_policy_preview',
    'Resolve policy step targets with status and reasons; optional issueId resolves subject-dependent steps.',
  ],
  ['org_escalation_events', 'Read the escalation audit trail for one subject.'],
  [
    'org_team_bootstrap',
    'Bootstrap units, agents, one board and unit-scoped escalation policies in one idempotent transaction.',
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
    notes: () => [{ tag: 'org-admin', text: ROOT_TRUST_NOTE }],
  }),
});
