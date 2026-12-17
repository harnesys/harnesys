import { Injectable } from '@harnesys/brix';
import type {
  CreateEvalBenchBody,
  EvalBenchSnapshot,
  EvalExperimentBudget,
  EvalExperimentOptions,
} from '@harnesys/contracts';
import { CreateEvalBenchBodySchema } from '@harnesys/contracts';
import { EvalValidation } from '../../domain/eval/eval.error.ts';
import { assertExperimentPlanCaps } from '../../domain/eval/eval-lab-policy.ts';
import { EvalRepositoryPort } from '../../domain/eval/eval-repository.port.ts';
import type { UserPrincipal } from '../../domain/identity/principal.ts';
import { toEvalBenchSnapshot } from './eval-snapshot.ts';

export interface CreateEvalBenchRequest {
  orgId: string;
  principal: UserPrincipal;
  title: string;
  prompt: string;
  repeatCount?: number;
  options?: EvalExperimentOptions;
  budget?: EvalExperimentBudget;
}

@Injectable()
export class CreateEvalBenchUseCase {
  constructor(private readonly repository: EvalRepositoryPort) {}

  async execute(request: CreateEvalBenchRequest): Promise<EvalBenchSnapshot> {
    const body: Partial<CreateEvalBenchBody> = {
      title: request.title,
      prompt: request.prompt,
      ...(request.repeatCount === undefined ? {} : { repeatCount: request.repeatCount }),
      ...(request.options === undefined ? {} : { options: request.options }),
      ...(request.budget === undefined ? {} : { budget: request.budget }),
    };
    const parsed = CreateEvalBenchBodySchema.safeParse(body);
    if (!parsed.success) {
      throw new EvalValidation('invalid_bench_body', { issues: parsed.error.issues });
    }
    const repeatCount = parsed.data.repeatCount ?? 1;
    assertExperimentPlanCaps({
      caseCount: 1,
      repeatCount,
      participantCount: 1,
      options: parsed.data.options,
      budget: parsed.data.budget,
    });
    const aggregate = await this.repository.createBench(request.orgId, {
      id: crypto.randomUUID(),
      title: parsed.data.title,
      prompt: parsed.data.prompt,
      createdByUserId: request.principal.userId,
      createdAt: new Date().toISOString(),
      repeatCount,
      suite: null,
      options: parsed.data.options ?? {},
      budget: parsed.data.budget ?? {},
    });
    return toEvalBenchSnapshot(aggregate);
  }
}
