import { Module } from '@harnesys/brix';
import { LlmModelPort, LlmProviderPort } from '../../domain/provider/llm-provider.port.ts';
import { LlmModelAdapter } from './llm-model.adapter.ts';
import { LlmProviderAdapter } from './llm-provider.adapter.ts';

@Module({
  global: true,
  providers: [
    { provide: LlmProviderPort, useClass: LlmProviderAdapter },
    { provide: LlmModelPort, useClass: LlmModelAdapter },
  ],
  exports: [LlmProviderPort, LlmModelPort],
})
export class ProviderModule {}
