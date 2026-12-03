import { Injectable } from '@harnesys/brix';
import type { AddIssueCommentBody, ListIssueCommentsResponse } from '@harnesys/contracts';
import { AgentRegistryPort } from '../../domain/agent/agent-registry.port.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import {
  IssueNotFoundException,
  IssueValidationException,
} from '../../domain/issue/issue.error.ts';
import type { IssueCommentInsert } from '../../domain/issue/issue.ts';
import { IssueCommentRepositoryPort } from '../../domain/issue/issue-comment-repository.port.ts';
import { IssueEventsPort } from '../../domain/issue/issue-events.port.ts';
import { IssueRepositoryPort } from '../../domain/issue/issue-repository.port.ts';
import { CollaborationActorResolver } from '../actors/collaboration-actor.resolver.ts';
import { toCommentPublic } from './issue-mappers.ts';

const COMMENT_EVENT_TEXT_LIMIT = 500;

export interface AddIssueCommentRequest {
  orgId: string;
  issueId: string;
  principal?: Principal;
  authorType?: 'human' | 'agent';
  authorAgentId?: string | null;
  body: AddIssueCommentBody;
}

@Injectable()
export class AddIssueCommentUseCase {
  constructor(
    private readonly issues: IssueRepositoryPort,
    private readonly comments: IssueCommentRepositoryPort,
    private readonly agents: AgentRegistryPort,
    private readonly events: IssueEventsPort,
    private readonly actingActors: CollaborationActorResolver,
  ) {}

  async execute(request: AddIssueCommentRequest): Promise<ListIssueCommentsResponse> {
    const issue = await this.issues.findById(request.orgId, request.issueId);
    if (!issue) {
      throw new IssueNotFoundException(request.issueId);
    }
    const authorAgentId = request.authorAgentId ?? null;
    if (authorAgentId && !(await this.agents.findById(request.orgId, authorAgentId))) {
      throw new IssueValidationException(`unknown comment author: ${authorAgentId}`);
    }
    const authorActorId = await this.actingActors.resolve({
      orgId: request.orgId,
      ...(request.principal === undefined ? {} : { principal: request.principal }),
      ...(authorAgentId === null ? {} : { agentId: authorAgentId }),
    });
    const record: IssueCommentInsert = {
      id: crypto.randomUUID(),
      orgId: request.orgId,
      issueId: issue.id,
      authorType: request.authorType ?? 'human',
      authorAgentId,
      authorActorId,
      body: request.body.body,
      createdAt: new Date().toISOString(),
    };
    const comment = await this.comments.insert(record);
    this.events.emit(request.orgId, {
      type: 'issue',
      issue,
      change: 'comment',
      comment: {
        id: comment.id,
        text: comment.body.slice(0, COMMENT_EVENT_TEXT_LIMIT),
        ...(comment.authorAgentId === null ? {} : { authorAgentId: comment.authorAgentId }),
      },
    });
    return { items: [toCommentPublic(comment)] };
  }
}
