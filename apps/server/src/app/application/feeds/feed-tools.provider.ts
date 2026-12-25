import { Injectable } from '@harnesys/brix';
import { ActorDirectory } from '../actors/actor-directory.ts';
import { WorkflowArtifactService } from '../workflows/runs/workflow-artifact.service.ts';
import type { OrgFeedsToolDeps } from './feed-tools.holder.ts';
import { setFeedsToolsDeps } from './feed-tools.holder.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';
import { UploadFeedAttachmentUseCase } from './upload-feed-attachment.use-case.ts';

@Injectable()
export class FeedsToolsProvider {
  constructor(
    private readonly listFeeds: ListFeedsUseCase,
    private readonly publishEntry: PublishFeedEntryUseCase,
    private readonly actors: ActorDirectory,
    private readonly uploadAttachment: UploadFeedAttachmentUseCase,
    private readonly workflowArtifacts: WorkflowArtifactService,
  ) {
    const deps: OrgFeedsToolDeps = {
      listFeeds: this.listFeeds,
      publishEntry: this.publishEntry,
      actors: this.actors,
      uploadAttachment: this.uploadAttachment,
      workflowArtifacts: this.workflowArtifacts,
    };
    setFeedsToolsDeps(deps);
  }
}
