import { Injectable } from '@harnesys/brix';
import type { HookHttpFetch } from 'harnesys';
import { HookHttpFetchPort } from '../../domain/http/hook-http-fetch.port.ts';
import { createHookHttpFetch } from './egress-guard.ts';

@Injectable()
export class EgressHookHttpFetchAdapter extends HookHttpFetchPort {
  private readonly fetcher = createHookHttpFetch();

  override fetch(): HookHttpFetch {
    return this.fetcher;
  }
}
