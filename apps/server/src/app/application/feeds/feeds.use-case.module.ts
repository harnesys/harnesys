import { Module } from '@harnesys/brix';
import { ActorUseCaseModule } from '../actors/actor.use-case.module.ts';
import { CreateFeedUseCase } from './create-feed.use-case.ts';
import { CreateFeedEntryUseCase } from './create-feed-entry.use-case.ts';
import { DeleteFeedUseCase } from './delete-feed.use-case.ts';
import { DeleteFeedAttachmentUseCase } from './delete-feed-attachment.use-case.ts';
import { FeedsToolsProvider } from './feed-tools.provider.ts';
import { GetFeedUseCase } from './get-feed.use-case.ts';
import { GetFeedAttachmentUseCase } from './get-feed-attachment.use-case.ts';
import { GetFeedCatalogUseCase } from './get-feed-catalog.use-case.ts';
import { ListFeedEntriesUseCase } from './list-feed-entries.use-case.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';
import { MarkFeedReadUseCase } from './mark-feed-read.use-case.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';
import { SetFeedArchiveUseCase } from './set-feed-archive.use-case.ts';
import { UpdateFeedUseCase } from './update-feed.use-case.ts';
import { UpdateFeedPreferencesUseCase } from './update-feed-preferences.use-case.ts';
import { UploadFeedAttachmentUseCase } from './upload-feed-attachment.use-case.ts';

const useCases = [
  GetFeedCatalogUseCase,
  ListFeedsUseCase,
  UpdateFeedPreferencesUseCase,
  GetFeedUseCase,
  CreateFeedUseCase,
  UpdateFeedUseCase,
  SetFeedArchiveUseCase,
  DeleteFeedUseCase,
  ListFeedEntriesUseCase,
  PublishFeedEntryUseCase,
  CreateFeedEntryUseCase,
  MarkFeedReadUseCase,
  UploadFeedAttachmentUseCase,
  GetFeedAttachmentUseCase,
  DeleteFeedAttachmentUseCase,
];

@Module({
  imports: [ActorUseCaseModule],
  providers: [...useCases, FeedsToolsProvider],
  exports: [...useCases],
})
export class FeedsUseCaseModule {}
