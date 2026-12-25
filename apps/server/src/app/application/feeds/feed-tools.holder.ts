import type { ActorDirectory } from '../actors/actor-directory.ts';
import type { WorkflowArtifactService } from '../workflows/runs/workflow-artifact.service.ts';
import type { ListFeedsUseCase } from './list-feeds.use-case.ts';
import type { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';
import type { UploadFeedAttachmentUseCase } from './upload-feed-attachment.use-case.ts';

export interface OrgFeedsToolDeps {
  listFeeds: Pick<ListFeedsUseCase, 'execute'>;
  publishEntry: Pick<PublishFeedEntryUseCase, 'execute'>;
  actors: Pick<ActorDirectory, 'ensureAgentActor'>;
  uploadAttachment: Pick<UploadFeedAttachmentUseCase, 'execute'>;
  workflowArtifacts: Pick<WorkflowArtifactService, 'readContent'>;
}

let current: OrgFeedsToolDeps | undefined;

export function setFeedsToolsDeps(deps: OrgFeedsToolDeps): void {
  current = deps;
}

export function feedsToolsDeps(): OrgFeedsToolDeps | undefined {
  return current;
}
