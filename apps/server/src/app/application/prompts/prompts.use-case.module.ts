import { Module } from '@harnesys/brix';
import { CreatePromptUseCase } from './create-prompt.use-case.ts';
import { DeletePromptUseCase } from './delete-prompt.use-case.ts';
import { EnhancePromptUseCase } from './enhance-prompt.use-case.ts';
import { GetPromptsUseCase } from './get-prompts.use-case.ts';
import { UpdatePromptUseCase } from './update-prompt.use-case.ts';

const useCases = [
  GetPromptsUseCase,
  CreatePromptUseCase,
  UpdatePromptUseCase,
  DeletePromptUseCase,
  EnhancePromptUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class PromptsUseCaseModule {}
