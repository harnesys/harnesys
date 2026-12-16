import {
  type CapabilityScope,
  type GeneratedImageArtifact,
  ImageGenerationPort,
  type ImageGenerationRequest,
  type ImageParameterCapabilities,
  imageCapabilities,
  type ThreadAttachmentPort,
} from 'harnesys';
import { LlmModelPort, LlmProviderPort } from '../../../domain/provider/llm-provider.port.ts';
import { createOrgModelsPort } from '../../../domain/provider/org-models.ts';
import { SecretStorePort } from '../../../domain/secret/secret-store.port.ts';
import { measuredCall } from '../../../domain/usage/measured-call.ts';
import type { ModelCallRecorder } from '../../../domain/usage/model-call-ledger.port.ts';
import { SdkImageAdapter } from '../../model-execution/sdk-image.adapter.ts';
import type { ModelCatalog } from '../model-catalog.ts';

interface OrgImageGenerationPortDeps {
  orgId: string;
  providers: LlmProviderPort;
  models: LlmModelPort;
  catalog: ModelCatalog;
  secrets: SecretStorePort;
  attachments: ThreadAttachmentPort;
  record: ModelCallRecorder;
}

function fileExtensionOf(mediaType: string): string {
  const subtype = mediaType.split('/')[1] ?? '';
  const clean = subtype.replace(/[^a-z0-9]/gi, '');
  return clean === '' ? 'png' : clean;
}

export class OrgImageGenerationPort extends ImageGenerationPort {
  constructor(private readonly deps: OrgImageGenerationPortDeps) {
    super();
  }

  async generate(
    scope: CapabilityScope,
    request: ImageGenerationRequest,
  ): Promise<GeneratedImageArtifact> {
    const modelsPort = createOrgModelsPort(
      scope.orgId,
      this.deps.providers,
      this.deps.models,
      this.deps.secrets,
    );
    let providerName: string;
    let modelName: string;
    if (request.provider !== undefined && request.model !== undefined) {
      providerName = request.provider;
      modelName = request.model;
    } else {
      const model = this.findImageModel();
      if (!model) {
        throw new Error(`no image model is attached to org ${scope.orgId}`);
      }
      providerName = model.providerName;
      modelName = model.modelName;
    }
    const binding = await modelsPort.get(providerName, modelName);
    const result = await measuredCall(
      this.deps.record,
      {
        kind: 'image',
        purpose: 'image.generate',
        model: binding.model.name,
        modelId: binding.model.id ?? null,
        agentId: scope.agentId ?? null,
        threadId: scope.threadId ?? null,
      },
      () =>
        new SdkImageAdapter().generate(binding, {
          prompt: request.prompt,
          ...(request.size ? { size: request.size } : {}),
          ...(request.negativePrompt ? { negativePrompt: request.negativePrompt } : {}),
          ...(request.seed === undefined ? {} : { seed: request.seed }),
        }),
      (result) => result.usage ?? { images: 1 },
    );
    return this.deps.attachments.put(scope, {
      name: `image-${Date.now()}.${fileExtensionOf(result.mimeType)}`,
      mediaType: result.mimeType,
      bytes: Buffer.from(result.base64, 'base64'),
    });
  }

  capabilities(
    _scope: CapabilityScope,
    selection?: Pick<ImageGenerationRequest, 'provider' | 'model'>,
  ): ImageParameterCapabilities {
    const pinnedProvider = selection?.provider;
    const pinnedModel = selection?.model;
    const target =
      pinnedProvider !== undefined && pinnedModel !== undefined
        ? { providerName: pinnedProvider, modelName: pinnedModel }
        : this.findImageModel();
    if (target === undefined) {
      return imageCapabilities('', '');
    }
    const provider = this.deps.catalog.providerByName(target.providerName);
    if (provider === undefined) {
      return imageCapabilities('', '');
    }
    return imageCapabilities(provider.driver, target.modelName);
  }

  private findImageModel(): { providerName: string; modelName: string } | undefined {
    for (const provider of this.deps.catalog.listProviders()) {
      if (!provider.enabled) {
        continue;
      }
      const model = this.deps.catalog.modelsOf(provider.id).find((entry) => entry.kind === 'image');
      if (model) {
        return { providerName: provider.name, modelName: model.name };
      }
    }
    return undefined;
  }
}
