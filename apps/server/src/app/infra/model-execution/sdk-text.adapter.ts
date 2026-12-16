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
    const gate = input.orgId === undefined ? undefined : this.modelGateFactory?.forOrg(input.orgId);
    const settings = {
      ...(input.effort === undefined ? {} : { effort: input.effort }),
      ...(input.maxOutputTokens === undefined
        ? {}
        : { generation: { maxTokens: input.maxOutputTokens } }),
    };
    const stream = callModel({
      binding,
      prompt: input.system ?? '',
      messages: [{ role: 'user', content: input.prompt }],
      toolNames: [],
      signalOrRegistry: undefined,
      ...(gate ? { gate } : {}),
      ...(Object.keys(settings).length > 0 ? { settings } : {}),
    });
    let text = '';
    let usage: unknown;
    for await (const chunk of stream) {
      if (chunk.type === 'completed') {
        text = chunk.text ?? '';
        usage = chunk.usage;
      }
    }
    return { text, ...(usage === undefined ? {} : { usage }) };
  }
}
