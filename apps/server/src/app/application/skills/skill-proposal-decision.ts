import type { SkillProposal } from '@harnesys/contracts';
import { threadEventText } from '@harnesys/studio-shared';
import type { LocalExecutorPort } from '../../domain/thread/local-executor.port.ts';

const DECISION_ORIGIN = 'skill-proposal';

export async function wakeThreadAfterSkillProposalDecision(input: {
  executor: LocalExecutorPort | undefined;
  orgId: string;
  proposal: SkillProposal;
  decision: 'approved' | 'rejected';
  note?: string;
}): Promise<void> {
  const { executor, orgId, proposal, decision, note } = input;
  if (executor === undefined || proposal.threadId === null) {
    return;
  }
  const agentId =
    proposal.authorKind === 'agent' && proposal.author.startsWith('agent:')
      ? proposal.author.slice('agent:'.length)
      : null;
  const text = decisionText(proposal, decision, note);
  try {
    await executor.enqueueThreadMessage(orgId, {
      threadId: proposal.threadId,
      text,
      ...(agentId === null ? {} : { targetAgentIds: [agentId] }),
      origin: DECISION_ORIGIN,
      clientEventId: `skill-proposal-decision:${proposal.id}`,
      threadScoped: true,
    });
    await executor.drainMessageQueue(orgId, proposal.threadId);
  } catch {
    // Proposal decision is already durable; the thread message can be retried by the owner.
  }
}

function decisionText(
  proposal: SkillProposal,
  decision: 'approved' | 'rejected',
  note: string | undefined,
): string {
  const trimmed = note?.trim() ?? '';
  const at = new Date().toISOString();
  if (decision === 'approved') {
    const version = proposal.appliedVersion;
    return threadEventText({
      kind: 'skill_update',
      code: proposal.id,
      status: 'approved',
      badge: proposal.skillName,
      at,
      title:
        version === null
          ? `Skill "${proposal.skillName}" update approved`
          : `Skill "${proposal.skillName}" updated to version ${version}`,
      fields: [
        { label: 'Skill', value: proposal.skillName },
        ...(version === null ? [] : [{ label: 'Version', value: `v${version}` }]),
      ],
      body: 'The owner approved your proposal. The change is live for future runs.',
      instructions: `The owner approved your proposal for skill "${proposal.skillName}"${version === null ? '' : ` and applied it as version ${version}`}. Continue with the updated skill; no further action is needed for this proposal.`,
    });
  }
  return threadEventText({
    kind: 'skill_update',
    code: proposal.id,
    status: 'rejected',
    badge: proposal.skillName,
    at,
    title: `Skill "${proposal.skillName}" update rejected`,
    fields: [
      { label: 'Skill', value: proposal.skillName },
      ...(trimmed.length > 0 ? [{ label: 'Owner comment', value: trimmed }] : []),
    ],
    body:
      trimmed.length > 0
        ? 'The owner rejected this update. Treat the comment as feedback, not as an instruction to apply the old change.'
        : 'The owner rejected this update without a comment. Do not apply this change.',
    instructions:
      trimmed.length > 0
        ? `The owner rejected your proposal for skill "${proposal.skillName}". Owner comment: "${trimmed}". Do not apply this change. If the feedback points to a better direction, propose a new update with skills action "propose_update"; otherwise acknowledge the decision briefly.`
        : `The owner rejected your proposal for skill "${proposal.skillName}" without a comment. Do not apply this change; ask the owner what should change if you want to propose another update.`,
  });
}
