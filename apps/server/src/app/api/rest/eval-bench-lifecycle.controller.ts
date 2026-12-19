import { Controller, Delete, HttpCode, Param, Patch, Post, UseGuards } from '@harnesys/brix';
import type { EvalBenchSnapshot } from '@harnesys/contracts';
import { DeleteEvalBenchUseCase } from '../../application/eval/delete-eval-bench.use-case.ts';
import { DuplicateEvalBenchUseCase } from '../../application/eval/duplicate-eval-bench.use-case.ts';
import { ResetEvalBenchUseCase } from '../../application/eval/reset-eval-bench.use-case.ts';
import { SetEvalArchiveUseCase } from '../../application/eval/set-eval-archive.use-case.ts';
import { StartEvalBenchUseCase } from '../../application/eval/start-eval-bench.use-case.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { DeskReadGuard, DeskWriteGuard } from '../guards/desk-access.guard.ts';
import { OrgAccessGuard } from '../guards/org-access.guard.ts';
import { SessionPrincipal } from '../guards/session.guard.ts';

@UseGuards(OrgAccessGuard, DeskReadGuard)
@Controller('orgs/:orgId/evals')
export class EvalBenchLifecycleController {
  constructor(
    private readonly startEvalBench: StartEvalBenchUseCase,
    private readonly resetEvalBench: ResetEvalBenchUseCase,
    private readonly deleteEvalBench: DeleteEvalBenchUseCase,
    private readonly duplicateEvalBench: DuplicateEvalBenchUseCase,
    private readonly setEvalArchive: SetEvalArchiveUseCase,
  ) {}

  @UseGuards(DeskWriteGuard)
  @Post(':benchId/rerun')
  @HttpCode(200)
  rerun(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<EvalBenchSnapshot> {
    return this.startEvalBench.execute({ orgId, benchId, principal, rerun: true });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':benchId/duplicate')
  @HttpCode(201)
  duplicate(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
    @SessionPrincipal() principal: UserPrincipal,
  ): Promise<EvalBenchSnapshot> {
    return this.duplicateEvalBench.execute({ orgId, benchId, principal });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':benchId/archive')
  @HttpCode(200)
  archive(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.setEvalArchive.execute({ orgId, benchId, archived: true });
  }

  @UseGuards(DeskWriteGuard)
  @Patch(':benchId/unarchive')
  @HttpCode(200)
  unarchive(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.setEvalArchive.execute({ orgId, benchId, archived: false });
  }

  @UseGuards(DeskWriteGuard)
  @Post(':benchId/reset')
  @HttpCode(200)
  reset(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<EvalBenchSnapshot> {
    return this.resetEvalBench.execute({ orgId, benchId });
  }

  @UseGuards(DeskWriteGuard)
  @Delete(':benchId')
  @HttpCode(200)
  async remove(
    @Param('orgId') orgId: string,
    @Param('benchId') benchId: string,
  ): Promise<{ ok: true }> {
    await this.deleteEvalBench.execute({ orgId, benchId });
    return { ok: true };
  }
}
