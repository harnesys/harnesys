import {
  Body,
  type BrixContext,
  Controller,
  Ctx,
  ForbiddenException,
  Param,
  Post,
} from '@harnesys/brix';
import { z } from 'zod';
import {
  NodeTicketAccess,
  ticketCredentialOf,
} from '../../application/identity/node-ticket-access.ts';
import { BrowseHostDirsUseCase } from '../../application/source/browse-host-dirs.use-case.ts';
import type { CreateHostDirResult } from '../../application/source/create-host-dir.use-case.ts';
import { CreateHostDirUseCase } from '../../application/source/create-host-dir.use-case.ts';
import type { HostDirectoryListing } from '../../domain/content/host-directory.ts';
import { authorize } from '../../domain/identity/authorize.ts';
import { sessionPrincipalOf } from '../guards/session.guard.ts';

const BrowseHostDirsBodySchema = z
  .object({
    path: z.string().optional(),
    hostId: z.string().min(1).optional(),
    connectionId: z.string().uuid().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.hostId !== undefined && body.connectionId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['connectionId'],
        message: 'provide either hostId or connectionId, not both',
      });
    }
  });
type BrowseHostDirsBody = z.infer<typeof BrowseHostDirsBodySchema>;

const CreateHostDirBodySchema = z
  .object({
    path: z.string().min(1),
    hostId: z.string().min(1).optional(),
    connectionId: z.string().uuid().optional(),
  })
  .superRefine((body, ctx) => {
    if (body.hostId !== undefined && body.connectionId !== undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['connectionId'],
        message: 'provide either hostId or connectionId, not both',
      });
    }
  });
type CreateHostDirBody = z.infer<typeof CreateHostDirBodySchema>;

@Controller('orgs/:orgId')
export class HostBrowseController {
  constructor(
    private readonly browseHostDirs: BrowseHostDirsUseCase,
    private readonly createHostDir: CreateHostDirUseCase,
    private readonly tickets: NodeTicketAccess,
  ) {}

  @Post('browse-dirs')
  async browse(
    @Param('orgId') orgId: string,
    @Body(BrowseHostDirsBodySchema) body: BrowseHostDirsBody,
    @Ctx() ctx: BrixContext,
  ): Promise<HostDirectoryListing> {
    const ticket = ticketCredentialOf(ctx.req.raw);
    if (ticket) {
      const verified = await this.tickets.verify({
        ticket,
        orgId,
        requiredActions: ['source.read'],
      });
      this.tickets.consume(verified);
      if (body.connectionId) {
        throw new ForbiddenException('ticket-bound requests cannot target an SSH connection');
      }
      if (body.hostId && body.hostId !== verified.claims.nodeId) {
        throw new ForbiddenException('ticket bound to the local host only');
      }
      return this.browseHostDirs.execute({
        orgId,
        hostId: verified.claims.nodeId,
        path: body.path,
      });
    }
    this.assertSession(ctx, orgId, 'source.read');
    return this.browseHostDirs.execute({
      orgId,
      path: body.path,
      hostId: body.hostId,
      connectionId: body.connectionId,
    });
  }

  @Post('create-dir')
  async createDir(
    @Param('orgId') orgId: string,
    @Body(CreateHostDirBodySchema) body: CreateHostDirBody,
    @Ctx() ctx: BrixContext,
  ): Promise<CreateHostDirResult> {
    const ticket = ticketCredentialOf(ctx.req.raw);
    if (ticket) {
      const verified = await this.tickets.verify({
        ticket,
        orgId,
        requiredActions: ['source.write'],
      });
      this.tickets.consume(verified);
      if (body.connectionId) {
        throw new ForbiddenException('ticket-bound requests cannot target an SSH connection');
      }
      if (body.hostId && body.hostId !== verified.claims.nodeId) {
        throw new ForbiddenException('ticket bound to the local host only');
      }
      return this.createHostDir.execute({
        orgId,
        hostId: verified.claims.nodeId,
        path: body.path,
      });
    }
    this.assertSession(ctx, orgId, 'source.write');
    return this.createHostDir.execute({
      orgId,
      path: body.path,
      hostId: body.hostId,
      connectionId: body.connectionId,
    });
  }

  private assertSession(
    ctx: BrixContext,
    orgId: string,
    capability: 'source.read' | 'source.write',
  ): void {
    const principal = sessionPrincipalOf(ctx);
    if (!principal || !authorize(principal, capability, { orgId })) {
      throw new ForbiddenException(`${capability} capability is required`);
    }
  }
}
