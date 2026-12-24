import { Module } from '@harnesys/brix';
import { ApprovePromotionUseCase } from './approve-promotion.use-case.ts';
import { DeletePinUseCase } from './delete-pin.use-case.ts';
import { DeleteSemanticUseCase } from './delete-semantic.use-case.ts';
import { GetMemoryOverviewUseCase } from './get-memory-overview.use-case.ts';
import { GetMemoryStatusUseCase } from './get-memory-status.use-case.ts';
import { ListMemoryRetrievalsUseCase } from './list-memory-retrievals.use-case.ts';
import { ListMemoryTracesUseCase } from './list-memory-traces.use-case.ts';
import { ListPinsUseCase } from './list-pins.use-case.ts';
import { ListPromotionsUseCase } from './list-promotions.use-case.ts';
import { ListSemanticUseCase } from './list-semantic.use-case.ts';
import { ReindexMemoryUseCase } from './reindex-memory.use-case.ts';
import { ReindexSemanticUseCase } from './reindex-semantic.use-case.ts';
import { RejectPromotionUseCase } from './reject-promotion.use-case.ts';
import { RunMemoryPassUseCase } from './run-memory-pass.use-case.ts';
import { UpdateSemanticUseCase } from './update-semantic.use-case.ts';
import { UpsertMemorySettingsUseCase } from './upsert-memory-settings.use-case.ts';
import { UpsertPinUseCase } from './upsert-pin.use-case.ts';
import { UpsertSemanticUseCase } from './upsert-semantic.use-case.ts';

const useCases = [
  ListPinsUseCase,
  UpsertPinUseCase,
  DeletePinUseCase,
  ListSemanticUseCase,
  UpsertSemanticUseCase,
  UpdateSemanticUseCase,
  DeleteSemanticUseCase,
  GetMemoryStatusUseCase,
  GetMemoryOverviewUseCase,
  ListMemoryTracesUseCase,
  ListMemoryRetrievalsUseCase,
  UpsertMemorySettingsUseCase,
  RunMemoryPassUseCase,
  ReindexMemoryUseCase,
  ReindexSemanticUseCase,
  ListPromotionsUseCase,
  ApprovePromotionUseCase,
  RejectPromotionUseCase,
];

@Module({
  providers: [...useCases],
  exports: [...useCases],
})
export class MemoryUseCaseModule {}
