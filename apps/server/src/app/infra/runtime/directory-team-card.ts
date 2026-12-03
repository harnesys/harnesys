import type {
  CapabilityScope,
  DirectoryPort,
  DirectoryTeamCard,
  DirectoryTeamUnit,
  InboxToolPort,
  InboxToolSummary,
  LlmNoteProvider,
} from 'harnesys';
import type { AgentRecord } from '../../domain/agent/agent.ts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';

const TEAM_CARD_MISSING =
  'Team card unavailable: this agent has no actor record yet; ask an org owner to reconcile the actor directory.';

export interface DirectoryTeamCardNoteDeps {
  orgId: string;
  directory: DirectoryPort;
  agents?: AgentRegistryPort;
  inbox?: InboxToolPort;
  inboxAvailable?: boolean;
}

export function createDirectoryTeamCardNote(deps: DirectoryTeamCardNoteDeps): LlmNoteProvider {
  return async (ctx) => {
    const card = await deps.directory.teamCard(deps.orgId, ctx.agentId);
    if (card === null) {
      return [{ tag: 'team', text: TEAM_CARD_MISSING }];
    }
    const inbox = await inboxSummary(deps, ctx.agentId);
    return [{ tag: 'team', text: formatTeamCard(card, inbox) }];
  };
}

export function formatTeamCard(
  card: DirectoryTeamCard,
  inbox: InboxToolSummary | null = null,
): string {
  if (card.unit === null) {
    return [independentLine(card), ...(inbox === null ? [] : [inboxLine(inbox)])].join('\n');
  }
  return [
    `You are ${card.actor.displayName}, an agent in unit ${card.unit.name}${unitLeadSuffix(card.unit)}.`,
    teammateLine(card),
    ...(card.parent === null ? [] : [`Parent: ${parentText(card.parent)}.`]),
    ...(inbox === null ? [] : [inboxLine(inbox)]),
  ].join('\n');
}

export function myInboxAvailable(agent: AgentRecord): boolean {
  const raw = agent.config.capabilitiesJson ?? agent.config.packs;
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return false;
  }
  const core = (raw as Record<string, unknown>).core;
  if (core === undefined || core === null || core === false) {
    return false;
  }
  if (core === true || typeof core !== 'object' || Array.isArray(core)) {
    return true;
  }
  const disabled = (core as Record<string, unknown>).disabledTools;
  return !(Array.isArray(disabled) && disabled.includes('my_inbox'));
}

async function inboxSummary(
  deps: DirectoryTeamCardNoteDeps,
  agentId: string,
): Promise<InboxToolSummary | null> {
  if (deps.inbox === undefined || deps.agents === undefined) {
    return null;
  }
  const agent = await deps.agents.findById(deps.orgId, agentId);
  const available =
    deps.inboxAvailable === undefined
      ? agent !== undefined && myInboxAvailable(agent)
      : deps.inboxAvailable;
  if (!available) {
    return null;
  }
  const scope: CapabilityScope = {
    orgId: deps.orgId,
    agentId,
    sourceIds: [],
    threadId: '',
  };
  return await deps.inbox.summary(scope);
}

function inboxLine(inbox: InboxToolSummary): string {
  return `Open inbox: ${inbox.unread} (${inbox.assignments} assignments, ${inbox.mentions} mentions).`;
}

function independentLine(card: DirectoryTeamCard): string {
  const owner = card.owner;
  if (owner === null) {
    return card.ownerConfigured
      ? `You are ${card.actor.displayName}, an independent agent; the configured owner record is missing; ask an org owner to repair it.`
      : `You are ${card.actor.displayName}, an independent agent; no owner configured.`;
  }
  if (owner.status === 'departed') {
    return `You are ${card.actor.displayName}, an independent agent; owner ${owner.displayName} has departed; ask the unit lead or an org owner to assign work.`;
  }
  if (owner.status === 'inactive') {
    return `You are ${card.actor.displayName}, an independent agent; owner ${owner.displayName} is inactive; ask an org owner to assign work.`;
  }
  return `You are ${card.actor.displayName}, an independent agent; owner: ${owner.displayName} (${kindLabel(owner.kind)}).`;
}

function teammateLine(card: DirectoryTeamCard): string {
  if (card.teammates.length === 0) {
    return 'Teammates: none.';
  }
  const listed = card.teammates
    .map(
      ({ actor, role }) =>
        `${actor.displayName} (${kindLabel(actor.kind)}${role === 'member' ? '' : `, ${role}`})`,
    )
    .join(', ');
  return `Teammates: ${listed}.`;
}

function parentText(parent: DirectoryTeamUnit): string {
  return `${parent.name}${unitLeadSuffix(parent)}`;
}

function unitLeadSuffix(unit: DirectoryTeamUnit): string {
  if (unit.lead === null) {
    return ' (no lead; ask an org owner to set one)';
  }
  if (unit.lead.status === 'departed') {
    return ` (lead: ${unit.lead.displayName}, ${kindLabel(unit.lead.kind)}, departed; ask an org owner to set a new lead)`;
  }
  if (unit.lead.status === 'inactive') {
    return ` (lead: ${unit.lead.displayName}, ${kindLabel(unit.lead.kind)}, inactive; ask an org owner to set a new lead)`;
  }
  return ` (lead: ${unit.lead.displayName}, ${kindLabel(unit.lead.kind)})`;
}

function kindLabel(kind: 'user' | 'agent'): string {
  return kind === 'user' ? 'person' : 'agent';
}
