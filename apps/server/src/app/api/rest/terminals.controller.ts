import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { z } from 'zod';
import { CreateHostTerminalUseCase } from '../../application/terminal/create-host-terminal.use-case.ts';
import { CreateTerminalSessionUseCase } from '../../application/terminal/create-terminal-session.use-case.ts';
import { DeleteTerminalSessionUseCase } from '../../application/terminal/delete-terminal-session.use-case.ts';
import { ListTerminalSessionsUseCase } from '../../application/terminal/list-terminal-sessions.use-case.ts';
import { RenameTerminalSessionUseCase } from '../../application/terminal/rename-terminal-session.use-case.ts';
import { StopTerminalSessionUseCase } from '../../application/terminal/stop-terminal-session.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

const CreateTerminalBodySchema = z.object({
  cwd: z.string().min(1).optional(),
});
type CreateTerminalBody = z.infer<typeof CreateTerminalBodySchema>;

const CreateHostTerminalBodySchema = z.object({
  connectionId: z.string().uuid(),
  cwd: z.string().min(1).optional(),
  purpose: z.enum(['logs']).optional(),
});
type CreateHostTerminalBody = z.infer<typeof CreateHostTerminalBodySchema>;

const RenameTerminalBodySchema = z.object({
  title: z.string().trim().min(1).max(80),
});
type RenameTerminalBody = z.infer<typeof RenameTerminalBodySchema>;

@Controller('orgs/:orgId/sources/:sourceId/terminals')
export class TerminalsController {
  constructor(
    private readonly listSessions: ListTerminalSessionsUseCase,
    private readonly createSession: CreateTerminalSessionUseCase,
    private readonly deleteSession: DeleteTerminalSessionUseCase,
    private readonly renameSession: RenameTerminalSessionUseCase,
    private readonly stopSession: StopTerminalSessionUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
  ): TerminalSessionRecord[] {
    return this.listSessions.execute({ projectId: sourceId });
  }

  @Post()
  create(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(CreateTerminalBodySchema) body: CreateTerminalBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<TerminalSessionRecord> {
    return this.createSession.execute({ principal, orgId, projectId: sourceId, cwd: body.cwd });
  }

  @Patch(':sessionId')
  rename(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
    @Body(RenameTerminalBodySchema) body: RenameTerminalBody,
  ): TerminalSessionRecord {
    return this.renameSession.execute({ projectId: sourceId, sessionId, title: body.title });
  }

  @Post(':sessionId/stop')
  @HttpCode(204)
  stop(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
  ): void {
    this.stopSession.execute({ projectId: sourceId, sessionId });
  }

  @Delete(':sessionId')
  @HttpCode(204)
  delete(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
  ): void {
    this.deleteSession.execute({ projectId: sourceId, sessionId });
  }
}

@Controller('orgs/:orgId/terminals')
export class OrgTerminalsController {
  constructor(
    private readonly listSessions: ListTerminalSessionsUseCase,
    private readonly createHostSession: CreateHostTerminalUseCase,
    private readonly deleteSession: DeleteTerminalSessionUseCase,
    private readonly renameSession: RenameTerminalSessionUseCase,
    private readonly stopSession: StopTerminalSessionUseCase,
  ) {}

  @Get()
  list(@Param('orgId') orgId: string): TerminalSessionRecord[] {
    return this.listSessions.execute({ orgId });
  }

  @Post()
  create(
    @Param('orgId') orgId: string,
    @Body(CreateHostTerminalBodySchema) body: CreateHostTerminalBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<TerminalSessionRecord> {
    return this.createHostSession.execute({
      principal,
      orgId,
      connectionId: body.connectionId,
      cwd: body.cwd,
      purpose: body.purpose,
    });
  }

  @Patch(':sessionId')
  rename(
    @Param('sessionId') sessionId: string,
    @Body(RenameTerminalBodySchema) body: RenameTerminalBody,
  ): TerminalSessionRecord {
    return this.renameSession.execute({ sessionId, title: body.title });
  }

  @Post(':sessionId/stop')
  @HttpCode(204)
  stop(@Param('orgId') _orgId: string, @Param('sessionId') sessionId: string): void {
    this.stopSession.execute({ sessionId });
  }

  @Delete(':sessionId')
  @HttpCode(204)
  delete(@Param('orgId') _orgId: string, @Param('sessionId') sessionId: string): void {
    this.deleteSession.execute({ sessionId });
  }
}
