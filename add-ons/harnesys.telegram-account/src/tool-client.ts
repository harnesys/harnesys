import type { AddonContext } from '@harnesys/sdk';
import { AddonError } from '@harnesys/sdk';
import { type CallQueue, createCallQueue } from './call-queue.ts';
import { type FeedCredentials, feedCredentials } from './credentials.ts';
import { openFeedClient } from './mtproto.ts';
import type { FeedClient } from './telegram-types.ts';
import { mapTelegramError } from './tool-errors.ts';

const CONNECTION = 'telegram-user';

interface ClientHolder {
  key: string;
  client: FeedClient;
}

interface OrgClientState {
  queue: CallQueue;
  holder: ClientHolder | null;
}

export type FeedClientOpener = (credentials: FeedCredentials) => Promise<FeedClient>;

export interface SharedClientRunner {
  withSharedClient<T>(ctx: AddonContext, run: (client: FeedClient) => Promise<T>): Promise<T>;
}

function orgKeyOf(ctx: AddonContext): string {
  return ctx.meta.orgId ?? 'default';
}

function clientKeyOf(accountId: string, credentials: FeedCredentials): string {
  return `${accountId}:${credentials.apiId}:${credentials.apiHash}:${credentials.session}`;
}

function closeQuietly(client: FeedClient): void {
  void client.close().catch(() => undefined);
}

export function createSharedClientRunner(
  openClient: FeedClientOpener = openFeedClient,
): SharedClientRunner {
  const states = new Map<string, OrgClientState>();

  function stateOf(orgKey: string): OrgClientState {
    let state = states.get(orgKey);
    if (state === undefined) {
      state = { queue: createCallQueue(), holder: null };
      states.set(orgKey, state);
    }
    return state;
  }

  async function boundClient(ctx: AddonContext, state: OrgClientState): Promise<ClientHolder> {
    const accounts = await ctx.accounts.list(CONNECTION);
    const accountId = accounts[0]?.accountId ?? '';
    const credentials = await feedCredentials(ctx);
    const key = clientKeyOf(accountId, credentials);
    if (state.holder !== null) {
      if (state.holder.key === key) {
        return state.holder;
      }
      const previous = state.holder;
      state.holder = null;
      closeQuietly(previous.client);
    }
    const client = await openClient(credentials);
    state.holder = { key, client };
    return state.holder;
  }

  return {
    withSharedClient<T>(ctx: AddonContext, run: (client: FeedClient) => Promise<T>): Promise<T> {
      const state = stateOf(orgKeyOf(ctx));
      return state.queue.run(async () => {
        const bound = await boundClient(ctx, state);
        try {
          return await run(bound.client);
        } catch (error) {
          if (
            error instanceof AddonError &&
            error.reason === 'account_failed' &&
            state.holder === bound
          ) {
            state.holder = null;
            closeQuietly(bound.client);
          }
          throw mapTelegramError(error);
        }
      });
    },
  };
}

const defaultRunner = createSharedClientRunner();

export function withSharedClient<T>(
  ctx: AddonContext,
  run: (client: FeedClient) => Promise<T>,
): Promise<T> {
  return defaultRunner.withSharedClient(ctx, run);
}
