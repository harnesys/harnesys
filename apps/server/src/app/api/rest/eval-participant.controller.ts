import { Body, Controller, HttpCode, Param, Patch, UseGuards } from '@harnesys/brix';
import type { EvalBenchSnapshot, UpdateEvalParticipantBody } from '@harnesys/contracts';
import { UpdateEvalParticipantBodySchema } from '@harnesys/contracts';
import { UpdateEvalParticipantUseCase } from '../../application/eval/update-eval-participant.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals')
export class EvalParticipantController {
  constructor(private readonly updateEvalParticipant: UpdateEvalParticipantUseCase) {}

  @UseGuards(DeskWriteGuard)
  @Patch(':benchId/participants/:participantId')
  @HttpCode(200)
  updateParticipant(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @Param('participantId') participantId: string,
    @SessionPrincipal() principal: UserPrincipal,
    @Body(UpdateEvalParticipantBodySchema) body: UpdateEvalParticipantBody,
  ): Promise<EvalBenchSnapshot> {
    return this.updateEvalParticipant.execute({
      orgId,
      benchId,
      participantId,
      principal,
      target: body.target,
      ...(body.label === undefined ? {} : { label: body.label }),
    });
  }
}
