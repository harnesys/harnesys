import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@harnesys/brix';
import type { TerminalSessionRecord } from '@harnesys/studio-shared';
import { z } from 'zod';
import { ArchiveTerminalSessionUseCase } from '../../application/terminal/archive-terminal-session.use-case.ts';
import { CreateHostTerminalUseCase } from '../../application/terminal/create-host-terminal.use-case.ts';
import { CreateTerminalSessionUseCase } from '../../application/terminal/create-terminal-session.use-case.ts';
import { DeleteTerminalSessionUseCase } from '../../application/terminal/delete-terminal-session.use-case.ts';
import { ListTerminalSessionsUseCase } from '../../application/terminal/list-terminal-sessions.use-case.ts';
import { RenameTerminalSessionUseCase } from '../../application/terminal/rename-terminal-session.use-case.ts';
import { StopTerminalSessionUseCase } from '../../application/terminal/stop-terminal-session.use-case.ts';
import { UnarchiveTerminalSessionUseCase } from '../../application/terminal/unarchive-terminal-session.use-case.ts';
import type { Principal } from '../../domain/identity/principal.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { TerminalOpenGuard, TerminalReadGuard } from '../guards/org-capability.guard.ts';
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

const ListTerminalsQuerySchema = z.object({
  includeArchived: z.enum(['true', 'false']).optional(),
});
type ListTerminalsQuery = z.infer<typeof ListTerminalsQuerySchema>;

@UseGuards(OrgAccessGuard, TerminalReadGuard)
@Controller('orgs/:orgId/sources/:sourceId/terminals')
export class TerminalsController {
  constructor(
    private readonly listSessions: ListTerminalSessionsUseCase,
    private readonly createSession: CreateTerminalSessionUseCase,
    private readonly deleteSession: DeleteTerminalSessionUseCase,
    private readonly renameSession: RenameTerminalSessionUseCase,
    private readonly stopSession: StopTerminalSessionUseCase,
    private readonly archiveSession: ArchiveTerminalSessionUseCase,
    private readonly unarchiveSession: UnarchiveTerminalSessionUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Query(ListTerminalsQuerySchema) query: ListTerminalsQuery,
  ): TerminalSessionRecord[] {
    return this.listSessions.execute({
      projectId: sourceId,
      includeArchived: query.includeArchived === 'true',
    });
  }

  @UseGuards(TerminalOpenGuard)
  @Post()
  create(
    @Param('orgId') orgId: string,
    @Param('sourceId') sourceId: string,
    @Body(CreateTerminalBodySchema) body: CreateTerminalBody,
    @SessionPrincipal() principal: Principal,
  ): Promise<TerminalSessionRecord> {
    return this.createSession.execute({ principal, orgId, projectId: sourceId, cwd: body.cwd });
  }

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId/archive')
  archive(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
  ): TerminalSessionRecord {
    return this.archiveSession.execute({ projectId: sourceId, sessionId });
  }

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId/unarchive')
  unarchive(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
  ): TerminalSessionRecord {
    return this.unarchiveSession.execute({ projectId: sourceId, sessionId });
  }

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId')
  rename(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
    @Body(RenameTerminalBodySchema) body: RenameTerminalBody,
  ): TerminalSessionRecord {
    return this.renameSession.execute({ projectId: sourceId, sessionId, title: body.title });
  }

  @UseGuards(TerminalOpenGuard)
  @Post(':sessionId/stop')
  @HttpCode(204)
  stop(
    @Param('orgId') _orgId: string,
    @Param('sourceId') sourceId: string,
    @Param('sessionId') sessionId: string,
  ): void {
    this.stopSession.execute({ projectId: sourceId, sessionId });
  }

  @UseGuards(TerminalOpenGuard)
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

@UseGuards(OrgAccessGuard, TerminalReadGuard)
@Controller('orgs/:orgId/terminals')
export class OrgTerminalsController {
  constructor(
    private readonly listSessions: ListTerminalSessionsUseCase,
    private readonly createHostSession: CreateHostTerminalUseCase,
    private readonly deleteSession: DeleteTerminalSessionUseCase,
    private readonly renameSession: RenameTerminalSessionUseCase,
    private readonly stopSession: StopTerminalSessionUseCase,
    private readonly archiveSession: ArchiveTerminalSessionUseCase,
    private readonly unarchiveSession: UnarchiveTerminalSessionUseCase,
  ) {}

  @Get()
  list(
    @Param('orgId') orgId: string,
    @Query(ListTerminalsQuerySchema) query: ListTerminalsQuery,
  ): TerminalSessionRecord[] {
    return this.listSessions.execute({
      orgId,
      includeArchived: query.includeArchived === 'true',
    });
  }

  @UseGuards(TerminalOpenGuard)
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

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId/archive')
  archive(
    @Param('orgId') _orgId: string,
    @Param('sessionId') sessionId: string,
  ): TerminalSessionRecord {
    return this.archiveSession.execute({ sessionId });
  }

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId/unarchive')
  unarchive(
    @Param('orgId') _orgId: string,
    @Param('sessionId') sessionId: string,
  ): TerminalSessionRecord {
    return this.unarchiveSession.execute({ sessionId });
  }

  @UseGuards(TerminalOpenGuard)
  @Patch(':sessionId')
  rename(
    @Param('sessionId') sessionId: string,
    @Body(RenameTerminalBodySchema) body: RenameTerminalBody,
  ): TerminalSessionRecord {
    return this.renameSession.execute({ sessionId, title: body.title });
  }

  @UseGuards(TerminalOpenGuard)
  @Post(':sessionId/stop')
  @HttpCode(204)
  stop(@Param('orgId') _orgId: string, @Param('sessionId') sessionId: string): void {
    this.stopSession.execute({ sessionId });
  }

  @UseGuards(TerminalOpenGuard)
  @Delete(':sessionId')
  @HttpCode(204)
  delete(@Param('orgId') _orgId: string, @Param('sessionId') sessionId: string): void {
    this.deleteSession.execute({ sessionId });
  }
}
