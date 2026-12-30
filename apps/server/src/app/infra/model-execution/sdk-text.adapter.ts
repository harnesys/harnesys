import { Injectable } from '@harnesys/brix';
import { callModel, type ModelBinding } from 'harnesys';
import type {
  TextGenerationInput,
  TextGenerationResult,
} from '../../domain/model-execution/text.port.ts';
import { TextGenerationPort } from '../../domain/model-execution/text.port.ts';
import { ModelGateFactoryPort } from '../../domain/model-quota/model-gate.port.ts';

@Injectable()
export class SdkTextAdapter extends TextGenerationPort {
  constructor(private readonly modelGateFactory?: ModelGateFactoryPort) {
    super();
  }

  async generate(binding: ModelBinding, input: TextGenerationInput): Promise<TextGenerationResult> {
    return this.collect(binding, input);
  }

  async generateStream(
    binding: ModelBinding,
    input: TextGenerationInput,
    onDelta: (text: string) => void,
  ): Promise<TextGenerationResult> {
    return this.collect(binding, input, onDelta);
  }

  private async collect(
    binding: ModelBinding,
    input: TextGenerationInput,
    onDelta?: (text: string) => void,
  ): Promise<TextGenerationResult> {
    const gate = input.orgId === undefined ? undefined : this.modelGateFactory?.forOrg(input.orgId);
    const generation = {
      ...(input.maxOutputTokens === undefined ? {} : { maxTokens: input.maxOutputTokens }),
      ...(input.providerRetryAttempts === undefined
        ? {}
        : { providerRetryAttempts: input.providerRetryAttempts }),
    };
    const settings = {
      ...(input.effort === undefined ? {} : { effort: input.effort }),
      ...(Object.keys(generation).length > 0 ? { generation } : {}),
    };
    const stream = callModel({
      binding,
      prompt: input.system ?? '',
      messages: [{ role: 'user', content: input.prompt }],
      toolNames: [],
      signalOrRegistry: input.signal,
      ...(gate ? { gate } : {}),
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
    });
    let text = '';
    let usage: unknown;
    for await (const chunk of stream) {
      if (chunk.type === 'delta') {
        onDelta?.(chunk.text);
      }
      if (chunk.type === 'completed') {
        text = chunk.text ?? '';
        usage = chunk.usage;
      }
    }
    return { text, ...(usage === undefined ? {} : { usage }) };
  }
}
