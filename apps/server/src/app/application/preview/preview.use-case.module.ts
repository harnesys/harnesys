import { Module } from '@harnesys/brix';
import { CreateExternalPreviewUseCase } from './create-external-preview.use-case.ts';
import { CreateProxyPreviewUseCase } from './create-proxy-preview.use-case.ts';
import { CreateStaticPreviewUseCase } from './create-static-preview.use-case.ts';
import { DeletePreviewUseCase } from './delete-preview.use-case.ts';
import { ListPreviewPortsUseCase } from './list-preview-ports.use-case.ts';
import { ListPreviewsUseCase } from './list-previews.use-case.ts';

const useCases = [
  ListPreviewsUseCase,
  ListPreviewPortsUseCase,
  CreateStaticPreviewUseCase,
  CreateProxyPreviewUseCase,
  CreateExternalPreviewUseCase,
  DeletePreviewUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class PreviewUseCaseModule {}
