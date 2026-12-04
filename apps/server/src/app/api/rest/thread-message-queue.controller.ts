import { Body, Controller, Delete, Get, HttpCode, Param, Post, UseGuards } from '@harnesys/brix';
import {
  type ThreadMessageEnqueueRequest,
  type ThreadMessageQueueItemRequest,
  type ThreadMessageQueueRequest,
  type ThreadMessageQueueResponse,
  ThreadMessageQueueUseCase,
} from '../../application/threads/thread-message-queue.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { DeskReadGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';
import { OrgIdHeader } from '../org-id.ts';
import {
  type ThreadQueueEnqueueBody,
  ThreadQueueEnqueueBodySchema,
} from './thread-message-queue.schema.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('threads')
export class ThreadMessageQueueController {
  constructor(private readonly queue: ThreadMessageQueueUseCase) {}

  @Get(':threadId/queue')
  list(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadMessageQueueResponse> {
    const request: ThreadMessageQueueRequest = { orgId, threadId, principal };
    return this.queue.list(request);
  }

  @Post(':threadId/queue')
  @HttpCode(200)
  enqueue(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @Body(ThreadQueueEnqueueBodySchema) body: ThreadQueueEnqueueBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadMessageQueueResponse> {
    const request: ThreadMessageEnqueueRequest = { orgId, threadId, body, principal };
    return this.queue.enqueue(request);
  }

  @Delete(':threadId/queue/:itemId')
  @HttpCode(204)
  remove(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @Param('itemId') itemId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<void> {
    const request: ThreadMessageQueueItemRequest = { orgId, threadId, itemId, principal };
    return this.queue.remove(request);
  }

  @Post(':threadId/queue/:itemId/deliver')
  @HttpCode(200)
  deliver(
    @OrgIdHeader() orgId: string,
    @Param('threadId') threadId: string,
    @Param('itemId') itemId: string,
    @SessionPrincipal() principal: Principal,
  ): Promise<ThreadMessageQueueResponse> {
    const request: ThreadMessageQueueItemRequest = { orgId, threadId, itemId, principal };
    return this.queue.deliver(request);
  }
}
