import type { SkillProposal, SkillProposalStatus } from '@harnesys/contracts';
import type {
  PromotionApplyInput,
  PromotionCandidate,
  PromotionFactRow,
  PromotionPendingSummary,
} from '../../domain/agent/agent-memory.port.ts';
import { AgentPromotionStorePort } from '../../domain/agent/agent-memory.port.ts';
import {
  type CreateSkillProposalInput,
  type SkillProposalDecision,
  SkillProposalsPort,
} from '../../domain/skills/skill-proposals.port.ts';

const ORG = 'org-1';

export class InboxPromotions extends AgentPromotionStorePort {
  summaries: PromotionPendingSummary[] = [];

  async pending(): Promise<PromotionFactRow[]> {
    return [];
  }

  async pendingSummary(orgId: string): Promise<PromotionPendingSummary[]> {
    return orgId === ORG ? this.summaries : [];
  }

  async deletePendingByFact(): Promise<void> {}
  async appendInstructionBlock(): Promise<boolean> {
    return true;
  }
  async setStatus(): Promise<boolean> {
    return true;
  }
  async markFactPromoted(): Promise<void> {}
  async candidates(): Promise<PromotionCandidate[]> {
    return [];
  }
  async applyPromotions(_input: PromotionApplyInput): Promise<void> {}
}

export class InboxSkillProposals extends SkillProposalsPort {
  rows: SkillProposal[] = [];

  create(input: CreateSkillProposalInput): SkillProposal {
    const proposal: SkillProposal = {
      id: `proposal-${this.rows.length + 1}`,
      skillName: input.skillName,
      baseVersion: input.baseVersion,
      rationale: input.rationale,
      author: input.author,
      authorKind: input.authorKind,
      threadId: input.threadId,
      createdAt: input.createdAt,
      base: input.base,
      proposed: input.proposed,
      status: 'pending',
      decidedAt: null,
      decidedBy: null,
      decidedNote: null,
      appliedVersion: null,
    };
    this.rows.push(proposal);
    return proposal;
  }

  async list(
    _orgId: string,
    query?: { status?: SkillProposalStatus; skillName?: string },
  ): Promise<SkillProposal[]> {
    return this.rows
      .filter(
        (row) =>
          (query?.status === undefined || row.status === query.status) &&
          (query?.skillName === undefined || row.skillName === query.skillName),
      )
      .sort(
        (left, right) =>
          right.createdAt.localeCompare(left.createdAt) || right.id.localeCompare(left.id),
      );
  }

  async get(_orgId: string, id: string): Promise<SkillProposal | undefined> {
    return this.rows.find((row) => row.id === id);
  }

  async decide(
    _orgId: string,
    id: string,
    decision: SkillProposalDecision,
  ): Promise<SkillProposal> {
    const row = this.rows.find((entry) => entry.id === id);
    if (row === undefined) {
      throw new Error(`missing proposal ${id}`);
    }
    Object.assign(row, {
      status: decision.status,
      decidedAt: decision.decidedAt,
      decidedBy: decision.decidedBy,
      decidedNote: decision.decidedNote,
      appliedVersion: decision.appliedVersion,
    });
    return row;
  }
}
