import type { HookHttpFetch } from 'harnesys';

export abstract class HookHttpFetchPort {
  abstract fetch(): HookHttpFetch;
}
