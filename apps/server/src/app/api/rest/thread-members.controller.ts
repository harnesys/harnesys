import { Body, Controller, Delete, HttpCode, Param, Patch, Post, UseGuards } from '@harnesys/brix';
import type {
  AddThreadMemberBody,
  AddThreadParticipantBody,
  ThreadSummary,
  UpdateThreadMemberBody,
  UpdateThreadReadStateBody,
  UpdateThreadVisibilityBody,
} from '@harnesys/contracts';
import {
  AddThreadMemberBodySchema,
  AddThreadParticipantBodySchema,
  UpdateThreadMemberBodySchema,
  UpdateThreadReadStateBodySchema,
  UpdateThreadVisibilityBodySchema,
} from '@harnesys/contracts';
import { AddThreadMemberUseCase } from '../../application/threads/add-thread-member.use-case.ts';
import { AddThreadParticipantUseCase } from '../../application/threads/add-thread-participant.use-case.ts';
import { LeaveThreadUseCase } from '../../application/threads/leave-thread.use-case.ts';
import { RemoveThreadMemberUseCase } from '../../application/threads/remove-thread-member.use-case.ts';
import { RemoveThreadParticipantUseCase } from '../../application/threads/remove-thread-participant.use-case.ts';
import { UpdateThreadMemberUseCase } from '../../application/threads/update-thread-member.use-case.ts';
import { UpdateThreadReadStateUseCase } from '../../application/threads/update-thread-read-state.use-case.ts';
import { UpdateThreadVisibilityUseCase } from '../../application/threads/update-thread-visibility.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/threads')
export class ThreadMembersController {
  constructor(
    private readonly addThreadMember: AddThreadMemberUseCase,
    private readonly updateThreadMember: UpdateThreadMemberUseCase,
    private readonly removeThreadMember: RemoveThreadMemberUseCase,
    private readonly leaveThread: LeaveThreadUseCase,
    private readonly updateThreadVisibility: UpdateThreadVisibilityUseCase,
    private readonly updateThreadReadState: UpdateThreadReadStateUseCase,
    private readonly addThreadParticipant: AddThreadParticipantUseCase,
    private readonly removeThreadParticipant: RemoveThreadParticipantUseCase,
  ) {}

  @Post(':threadId/members')
  @HttpCode(201)
  addMember(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AddThreadMemberBodySchema) body: AddThreadMemberBody,
  ): Promise<ThreadSummary> {
    return this.addThreadMember.execute({ orgId, threadId, principal, body });
  }

  @Patch(':threadId/members/:actorId')
  updateMember(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('actorId') actorId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadMemberBodySchema) body: UpdateThreadMemberBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadMember.execute({ orgId, threadId, actorId, principal, body });
  }

  @Delete(':threadId/members/:actorId')
  @HttpCode(200)
  removeMember(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('actorId') actorId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.removeThreadMember.execute({ orgId, threadId, actorId, principal });
  }

  @Post(':threadId/leave')
  @HttpCode(200)
  leave(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.leaveThread.execute({ orgId, threadId, principal });
  }

  @Patch(':threadId/visibility')
  visibility(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadVisibilityBodySchema) body: UpdateThreadVisibilityBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadVisibility.execute({ orgId, threadId, principal, body });
  }

  @Patch(':threadId/read-state')
  readState(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(UpdateThreadReadStateBodySchema) body: UpdateThreadReadStateBody,
  ): Promise<ThreadSummary> {
    return this.updateThreadReadState.execute({ orgId, threadId, principal, body });
  }
  @Post(':threadId/participants')
  @HttpCode(201)
  async addParticipant(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
    @Body(AddThreadParticipantBodySchema) body: AddThreadParticipantBody,
  ): Promise<ThreadSummary> {
    return this.addThreadParticipant.execute({ orgId, threadId, body, principal });
  }

  @Delete(':threadId/participants/:participantId')
  @HttpCode(200)
  async removeParticipant(
    @Param('orgId') orgId: string,
    @Param('threadId') threadId: string,
    @Param('participantId') participantId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadSummary> {
    return this.removeThreadParticipant.execute({ orgId, threadId, participantId, principal });
  }
}
