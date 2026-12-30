import { Injectable, ValidationException } from '@harnesys/brix';
import { TextGenerationPort } from '../../domain/model-execution/text.port.ts';
import { PromptValidationException } from '../../domain/prompts/prompt.error.ts';
import type { LlmModel, LlmProvider } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { OrgSettingsPort } from '../../domain/skills/org-settings.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';
import {
  buildEnhancePrompt,
  cleanEnhancedPrompt,
  describePromptEnhanceError,
} from './prompt-enhancer-prompt.ts';

export interface EnhancePromptInput {
  orgId: string;
  text: string;
  signal?: AbortSignal;
}

export interface EnhancePromptResult {
  prompt: string;
}

const PROMPT_ENHANCE_REASONING_EFFORT = 'none';

@Injectable()
export class EnhancePromptUseCase {
  constructor(
    private readonly settings: OrgSettingsPort,
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly text: TextGenerationPort,
    private readonly ledger: ModelCallLedgerPort,
  ) {}

  async execute(
    input: EnhancePromptInput,
    onDelta: (text: string) => void,
  ): Promise<EnhancePromptResult> {
    const raw = input.text.trim();
    if (!raw) {
      throw new PromptValidationException('prompt text is required');
    }
    const { promptEnhancer } = await this.settings.load(input.orgId);
    const binding = await this.resolveBinding(input.orgId, promptEnhancer.modelId);
    const { system, prompt } = buildEnhancePrompt({
      text: raw,
      instructions: promptEnhancer.instructions,
    });
    try {
      const result = await measuredCall(
        (entry) => this.ledger.record(input.orgId, entry),
        {
          kind: 'chat',
          purpose: 'prompt.enhance',
          model: binding.model.name,
          modelId: binding.model.id ?? null,
        },
        async () => {
          const generated = await this.text.generateStream(
            binding,
            {
              system,
              prompt,
              effort: PROMPT_ENHANCE_REASONING_EFFORT,
              orgId: input.orgId,
              providerRetryAttempts: 1,
              ...(input.signal ? { signal: input.signal } : {}),
            },
            onDelta,
          );
          if (input.signal?.aborted) {
            const aborted = new Error('prompt enhancement cancelled');
            aborted.name = 'AbortError';
            throw aborted;
          }
          return generated;
        },
        (generated) => generated.usage,
      );
      const enhanced = cleanEnhancedPrompt(result.text);
      if (!enhanced) {
        throw new PromptValidationException(
          'the model returned no enhanced prompt; pick a chat model in Chat settings',
        );
      }
      return { prompt: enhanced };
    } catch (err) {
      if (err instanceof ValidationException) {
        throw err;
      }
      throw new PromptValidationException(describePromptEnhanceError(err));
    }
  }

  private async resolveBinding(orgId: string, modelId: string) {
    const ref = await this.resolveModel(orgId, modelId);
    const provider = await this.providers.findById(orgId, ref.providerId);
    if (!provider) {
      throw new PromptValidationException('prompt enhancer model provider not found');
    }
    return createOrgModelsPort(orgId, this.providers, this.models, this.secrets).get(
      provider.name,
      ref.name,
    );
  }

  private async resolveModel(orgId: string, modelId: string): Promise<LlmModel> {
    const pinned = modelId.trim();
    if (pinned) {
      const model = await this.models.findById(orgId, pinned);
      if (!model) {
        throw new PromptValidationException(
          'prompt enhancer model not found, pick another in Chat settings',
        );
      }
      return this.assertChatModel(model);
    }
    const fallback = await this.firstChatModel(orgId);
    if (!fallback) {
      throw new PromptValidationException('attach a chat model to improve prompts');
    }
    return fallback;
  }

  private async firstChatModel(orgId: string): Promise<LlmModel | undefined> {
    const providers: LlmProvider[] = (await this.providers.list(orgId)).filter(
      (provider) => provider.enabled,
    );
    for (const provider of providers) {
      const model = (await this.models.listByProvider(orgId, provider.id)).find(
        (entry) => entry.kind === 'chat',
      );
      if (model) {
        return model;
      }
    }
    return undefined;
  }

  private assertChatModel(model: LlmModel): LlmModel {
    if (model.kind !== 'chat') {
      throw new PromptValidationException(`model ${model.name} is not a chat model`);
    }
    return model;
  }
}
