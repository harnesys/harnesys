import { Module } from '@harnesys/brix';
import { CreateProxyPreviewUseCase } from './create-proxy-preview.use-case.ts';
import { CreateStaticPreviewUseCase } from './create-static-preview.use-case.ts';
import { DeletePreviewUseCase } from './delete-preview.use-case.ts';
import { ListPreviewsUseCase } from './list-previews.use-case.ts';

const useCases = [
  ListPreviewsUseCase,
  CreateStaticPreviewUseCase,
  CreateProxyPreviewUseCase,
  DeletePreviewUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class PreviewUseCaseModule {}
