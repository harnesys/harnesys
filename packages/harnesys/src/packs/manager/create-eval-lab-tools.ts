import type { CapabilityScope } from '../../domain/pack.ts';
import type { EvalLabToolsPort } from '../../ports/eval-lab-tools.ts';
import type { ToolDefinition } from '../../ports/tools.ts';
import { createEvalLabExperimentRunTools } from './create-eval-lab-experiment-run-tools.ts';
import { createEvalLabExperimentSetupTools } from './create-eval-lab-experiment-setup-tools.ts';
import { createEvalLabPresetTools } from './create-eval-lab-preset-tools.ts';
import { createEvalLabReportTools } from './create-eval-lab-report-tools.ts';
import { createEvalLabRunnerTools } from './create-eval-lab-runner-tools.ts';
import { createEvalLabSuiteTools } from './create-eval-lab-suite-tools.ts';
import { createEvalLabVariantTools } from './create-eval-lab-variant-tools.ts';

export function createEvalLabTools(
  evalLab: EvalLabToolsPort,
  resolveScope: () => CapabilityScope,
): ToolDefinition[] {
  return [
    ...createEvalLabPresetTools(evalLab, resolveScope),
    ...createEvalLabSuiteTools(evalLab, resolveScope),
    ...createEvalLabRunnerTools(evalLab, resolveScope),
    ...createEvalLabVariantTools(evalLab, resolveScope),
    ...createEvalLabExperimentRunTools(evalLab, resolveScope),
    ...createEvalLabExperimentSetupTools(evalLab, resolveScope),
    ...createEvalLabReportTools(evalLab, resolveScope),
  ];
}
