import { Injectable } from '@harnesys/brix';
import type { FeedCatalogResponse } from '@harnesys/contracts';
import {
  FEED_EVENT_CATALOG,
  FEED_EVENT_CATEGORIES,
  FEED_TEMPLATES,
} from '../../domain/feeds/feed-event-catalog.ts';

@Injectable()
export class GetFeedCatalogUseCase {
  execute(): FeedCatalogResponse {
    return {
      categories: [...FEED_EVENT_CATEGORIES],
      events: [...FEED_EVENT_CATALOG],
      templates: [...FEED_TEMPLATES],
    };
  }
}
