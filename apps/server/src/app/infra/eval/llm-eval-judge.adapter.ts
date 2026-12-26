import { Inject, Injectable, Logger } from '@harnesys/brix';
import {
  EVAL_JUDGE_DEFAULT_MIN_SCORE,
  EVAL_MAX_JUDGE_RATIONALE_CHARS,
  type EvalCriterion,
  type EvalJsonValue,
} from '@harnesys/contracts';
import type { ModelBinding } from 'harnesys';
import { resolveOrgDefaultModelRef } from '../../application/agents/org-default-model.ts';
import type { EvalGraderResult } from '../../domain/eval/eval-grader.port.ts';
import { type EvalJudgeInput, EvalJudgePort } from '../../domain/eval/eval-judge.port.ts';
import { EvalJudgeFailure } from '../../domain/eval/eval-lab.error.ts';
import { TextGenerationPort } from '../../domain/model-execution/text.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import { redactCliText } from './cli-text-redaction.ts';
import {
  EVAL_JUDGE_GRADER_VERSION,
  EVAL_JUDGE_MAX_OUTPUT_TOKENS,
  EVAL_JUDGE_PROMPT_VERSION,
  type JudgeOutput,
  parseJudgeOutput,
  prepareJudgePrompt,
  verifyJudgeCitations,
} from './eval-judge-prompt.ts';

export {
  EVAL_JUDGE_GRADER_VERSION,
  EVAL_JUDGE_PROMPT_VERSION,
  JudgeOutputSchema,
} from './eval-judge-prompt.ts';

interface ResolvedJudgeModel {
  binding: ModelBinding;
  providerId: string;
  modelId: string;
  providerName: string;
  modelName: string;
}

type JudgeCriterion = Extract<EvalCriterion, { kind: 'judge' }>;

function isJudgeCriterion(criterion: EvalCriterion): criterion is JudgeCriterion {
  return criterion.kind === 'judge';
}

function modelRefValue(input: EvalJudgeInput): EvalJsonValue {
  const ref = input.scoring.judgeModelRef;
  if (ref === undefined || ref === null) {
    return null;
  }
  return { providerId: ref.providerId, modelId: ref.modelId };
}

function usageValue(
  result: { text: string; usage?: unknown },
  inputTokensEstimate: number,
): EvalJsonValue {
  const base: Record<string, EvalJsonValue> = {
    inputTokensEstimate,
    outputTokensEstimate: Math.ceil(result.text.length / 4),
  };
  if (result.usage !== undefined && result.usage !== null) {
    try {
      const cloned: unknown = JSON.parse(JSON.stringify(result.usage));
      base.usage = cloned as EvalJsonValue;
    } catch {}
  }
  return base;
}

function errorText(error: unknown): string {
  return redactCliText(error instanceof Error ? error.message : String(error)).slice(0, 300);
}

@Injectable()
export class LlmEvalJudgeAdapter extends EvalJudgePort {
  private readonly logger: Logger;

  constructor(
    private readonly text: TextGenerationPort,
    private readonly models: LlmModelPort,
    private readonly providers: LlmProviderPort,
    private readonly secrets: SecretStorePort,
    private readonly settings: OrgSettingsPort,
    private readonly ledger: ModelCallLedgerPort,
    @Inject(Logger) logger: Logger,
  ) {
    super();
    this.logger = logger.child('llm-eval-judge');
  }

  override async judge(input: EvalJudgeInput): Promise<EvalGraderResult[]> {
    const criteria = input.criteria.filter(isJudgeCriterion);
    if (criteria.length === 0) {
      return [];
    }
    const resolved = await this.resolveJudgeModel(input.orgId, input.scoring.judgeModelRef);
    if (resolved === null) {
      return criteria.map((criterion) => this.unavailableResult(input, criterion));
    }
    const results: EvalGraderResult[] = [];
    for (const criterion of criteria) {
      results.push(await this.judgeCriterion(input, criterion, resolved));
    }
    return results;
  }

  private unavailableResult(input: EvalJudgeInput, criterion: JudgeCriterion): EvalGraderResult {
    const ref = input.scoring.judgeModelRef;
    const graderId =
      ref === undefined || ref === null ? 'org-default' : `${ref.providerId}/${ref.modelId}`;
    return {
      criterionKey: criterion.id,
      graderKind: 'judge',
      graderId,
      graderVersion: EVAL_JUDGE_GRADER_VERSION,
      passed: null,
      score: null,
      confidence: null,
      rationale: 'judge_unavailable',
      evidence: { available: false },
      provenance: {
        promptVersion: EVAL_JUDGE_PROMPT_VERSION,
        rubricVersion: EVAL_JUDGE_GRADER_VERSION,
        modelRef: modelRefValue(input),
        unavailable: true,
      },
    };
  }

  private async judgeCriterion(
    input: EvalJudgeInput,
    criterion: JudgeCriterion,
    resolved: ResolvedJudgeModel,
  ): Promise<EvalGraderResult> {
    const prepared = prepareJudgePrompt(input, criterion);
    let raw: string;
    let usage: EvalJsonValue;
    try {
      const result = await measuredCall(
        (entry) => this.ledger.record(input.orgId, entry),
        {
          kind: 'chat',
          purpose: 'eval.judge',
          model: resolved.binding.model.name,
          modelId: resolved.binding.model.id ?? resolved.modelId,
        },
        () =>
          this.text.generate(resolved.binding, {
            system: prepared.system,
            prompt: prepared.prompt,
            maxOutputTokens: EVAL_JUDGE_MAX_OUTPUT_TOKENS,
            orgId: input.orgId,
          }),
        (generated) => generated.usage,
      );
      raw = result.text;
      usage = usageValue(result, prepared.inputTokensEstimate);
    } catch (error) {
      this.logger.warn(
        { orgId: input.orgId, criterionKey: criterion.id, error: errorText(error) },
        'eval judge model call failed',
      );
      throw new EvalJudgeFailure('judge_call_failed', {
        criterionKey: criterion.id,
        reason: errorText(error),
      });
    }
    let parsed: JudgeOutput;
    try {
      parsed = parseJudgeOutput(raw);
    } catch {
      throw new EvalJudgeFailure('judge_output_invalid', { criterionKey: criterion.id });
    }
    const citations = verifyJudgeCitations(parsed.citations, prepared.references);
    const passed =
      criterion.minScore !== undefined
        ? parsed.score >= criterion.minScore
        : (parsed.passed ?? parsed.score >= EVAL_JUDGE_DEFAULT_MIN_SCORE);
    let confidence = parsed.confidence ?? null;
    if (citations.unverifiedCitations > 0) {
      if (confidence === null) {
        confidence = 0.25;
      } else if (citations.totalCitations === citations.unverifiedCitations) {
        confidence = Math.min(confidence, 0.2);
      } else {
        confidence = Math.min(confidence, 0.5);
      }
    }
    const rationale =
      redactCliText(parsed.rationale).slice(0, EVAL_MAX_JUDGE_RATIONALE_CHARS) || 'judge';
    return {
      criterionKey: criterion.id,
      graderKind: 'judge',
      graderId: `${resolved.providerId}/${resolved.modelId}`,
      graderVersion: EVAL_JUDGE_GRADER_VERSION,
      passed,
      score: parsed.score,
      confidence,
      rationale,
      evidence: {
        score: parsed.score,
        minScore: criterion.minScore ?? null,
        citations: citations.citations,
        unverifiedCitations: citations.unverifiedCitations,
      },
      provenance: {
        promptVersion: EVAL_JUDGE_PROMPT_VERSION,
        rubricVersion: EVAL_JUDGE_GRADER_VERSION,
        model: {
          providerId: resolved.providerId,
          modelId: resolved.modelId,
          providerName: resolved.providerName,
          modelName: resolved.modelName,
        },
        modelRef: modelRefValue(input),
        usage,
        verifiedCitations: citations.citations.length,
        unverifiedCitations: citations.unverifiedCitations,
        totalCitations: citations.totalCitations,
      },
    };
  }

  private async resolveJudgeModel(
    orgId: string,
    ref: { providerId: string; modelId: string } | null | undefined,
  ): Promise<ResolvedJudgeModel | null> {
    const modelsPort = createOrgModelsPort(orgId, this.providers, this.models, this.secrets);
    if (ref !== undefined && ref !== null) {
      const provider = await this.providers.findById(orgId, ref.providerId);
      if (provider === undefined || !provider.enabled) {
        return null;
      }
      const model = await this.models.findById(orgId, ref.modelId);
      if (model === undefined || model.providerId !== provider.id || model.kind !== 'chat') {
        return null;
      }
      try {
        const binding = await modelsPort.get(provider.name, model.name);
        return {
          binding,
          providerId: provider.id,
          modelId: model.id,
          providerName: provider.name,
          modelName: model.name,
        };
      } catch {
        return null;
      }
    }
    try {
      const defaultRef = await resolveOrgDefaultModelRef({
        orgId,
        settings: this.settings,
        models: this.models,
        providers: this.providers,
      });
      const provider = await this.providers.findByName(orgId, defaultRef.provider);
      if (provider === undefined || !provider.enabled) {
        return null;
      }
      const model = await this.models.findByProviderAndName(orgId, provider.id, defaultRef.model);
      if (model === undefined || model.kind !== 'chat') {
        return null;
      }
      const binding = await modelsPort.get(defaultRef.provider, defaultRef.model);
      return {
        binding,
        providerId: provider.id,
        modelId: model.id,
        providerName: provider.name,
        modelName: model.name,
      };
    } catch {
      return null;
    }
  }
}
