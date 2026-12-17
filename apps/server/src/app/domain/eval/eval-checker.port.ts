import type { EvalGradeContext, EvalGraderResult } from './eval-grader.port.ts';

export type EvalCheckerInput = EvalGradeContext;

export abstract class EvalCheckerPort {
  abstract check(input: EvalCheckerInput): Promise<EvalGraderResult[]>;
}
