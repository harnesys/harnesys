import { Injectable } from '@harnesys/brix';
import { driverMechanism } from 'harnesys';
import type { ImageGenerationResult } from '../../domain/model-execution/image.port.ts';
import { ImagePort } from '../../domain/model-execution/image.port.ts';
import { UnsupportedCapabilityException } from '../../domain/model-execution/model-execution.error.ts';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../domain/usage/measured-call.ts';
import { ModelCallLedgerPort } from '../../domain/usage/model-call-ledger.port.ts';

export interface GenerateImageInput {
  orgId: string;
  provider: string;
  model: string;
  prompt: string;
  size?: string;
  negativePrompt?: string;
  seed?: number;
}

@Injectable()
export class GenerateImageUseCase {
  constructor(
    private readonly providers: LlmProviderPort,
    private readonly models: LlmModelPort,
    private readonly secrets: SecretStorePort,
    private readonly image: ImagePort,
    private readonly ledger: ModelCallLedgerPort,
  ) {}

  async execute(input: GenerateImageInput): Promise<ImageGenerationResult> {
    const binding = await createOrgModelsPort(
      input.orgId,
      this.providers,
      this.models,
      this.secrets,
    ).get(input.provider, input.model);
    if (driverMechanism(binding.driver, 'image') === 'none') {
      throw new UnsupportedCapabilityException('image', binding.driver);
    }
    return await measuredCall(
      (entry) => this.ledger.record(input.orgId, entry),
      {
        kind: 'image',
        purpose: 'image.generate',
        model: binding.model.name,
        modelId: binding.model.id ?? null,
      },
      () =>
        this.image.generate(binding, {
          prompt: input.prompt,
          size: input.size,
          negativePrompt: input.negativePrompt,
          seed: input.seed,
        }),
      (result) => result.usage ?? { images: 1 },
    );
  }
}
