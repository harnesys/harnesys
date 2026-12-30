import type { SkillProposal, SkillProposalContent, SkillProposalStatus } from '@harnesys/contracts';

export interface CreateSkillProposalInput {
  orgId: string;
  skillName: string;
  baseVersion: number | null;
  rationale: string;
  author: string;
  authorKind: 'agent' | 'user' | 'system';
  threadId: string | null;
  base: {
    description: string;
    whenToUse?: string;
    instructions: string;
    files: { path: string; content: string }[];
  };
  proposed: SkillProposalContent;
  createdAt: string;
}

export interface SkillProposalDecision {
  status: Exclude<SkillProposalStatus, 'pending'>;
  decidedAt: string;
  decidedBy: string;
  decidedNote: string | null;
  appliedVersion: number | null;
}

export abstract class SkillProposalsPort {
  abstract create(input: CreateSkillProposalInput): SkillProposal;
  abstract list(
    orgId: string,
    query?: { status?: SkillProposalStatus; skillName?: string },
  ): Promise<SkillProposal[]>;
  abstract get(orgId: string, id: string): Promise<SkillProposal | undefined>;
  abstract decide(
    orgId: string,
    id: string,
    decision: SkillProposalDecision,
  ): Promise<SkillProposal>;
}
