import { Injectable } from '@harnesys/brix';
import { ActorDirectory } from '../actors/actor-directory.ts';
import type { OrgFeedsToolDeps } from './feed-tools.holder.ts';
import { setFeedsToolsDeps } from './feed-tools.holder.ts';
import { ListFeedsUseCase } from './list-feeds.use-case.ts';
import { PublishFeedEntryUseCase } from './publish-feed-entry.use-case.ts';

@Injectable()
export class FeedsToolsProvider {
  constructor(
    private readonly listFeeds: ListFeedsUseCase,
    private readonly publishEntry: PublishFeedEntryUseCase,
    private readonly actors: ActorDirectory,
  ) {
    const deps: OrgFeedsToolDeps = {
      listFeeds: this.listFeeds,
      publishEntry: this.publishEntry,
      actors: this.actors,
    };
    setFeedsToolsDeps(deps);
  }
}
