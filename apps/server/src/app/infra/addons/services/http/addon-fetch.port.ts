import { Injectable } from '@harnesys/brix';
import { pinnedFetch } from '../../../http/pinned-fetch.ts';

export abstract class AddonHttpFetchPort {
  abstract fetch(
    url: URL,
    init: RequestInit,
    pinnedAddresses?: readonly string[],
  ): Promise<Response>;
}

@Injectable()
export class SystemAddonFetch extends AddonHttpFetchPort {
  fetch(url: URL, init: RequestInit, pinnedAddresses?: readonly string[]): Promise<Response> {
    if (pinnedAddresses !== undefined && pinnedAddresses.length > 0) {
      return pinnedFetch(url, init, pinnedAddresses);
    }
    return fetch(url, init);
  }
}
