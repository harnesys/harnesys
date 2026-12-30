import { describe, expect, test } from 'bun:test';
import type { AddonContext } from '@harnesys/sdk';
import { gmailTools } from './gmail-tools.ts';

interface HttpCall {
  url: string;
  method?: string;
  accountId?: string;
}

interface HarnessOptions {
  config?: Record<string, unknown>;
  accounts?: Array<{ accountId: string; label: string; externalAccountId: string; status: string }>;
  respond: (call: HttpCall) => unknown;
}

function makeHarness(options: HarnessOptions): {
  ctx: AddonContext;
  calls: HttpCall[];
  writes: Array<{ path: string }>;
} {
  const calls: HttpCall[] = [];
  const writes: Array<{ path: string }> = [];
  const partial: Partial<AddonContext> = {
    config: {
      get: async (keys?: string[]) => {
        const source = options.config ?? {};
        if (keys === undefined) {
          return { ...source };
        }
        const picked: Record<string, unknown> = {};
        for (const key of keys) {
          if (key in source) {
            picked[key] = source[key];
          }
        }
        return picked;
      },
    },
    accounts: {
      list: async () => options.accounts ?? [],
      report: async () => undefined,
      access: async () => ({ credentials: {} }),
    },
    http: {
      fetch: async (params: { url: string; method?: string; auth?: { accountId?: string } }) => {
        const call: HttpCall = {
          url: params.url,
          ...(params.method === undefined ? {} : { method: params.method }),
          ...(params.auth?.accountId === undefined ? {} : { accountId: params.auth.accountId }),
        };
        calls.push(call);
        const body = options.respond(call);
        return {
          status: 200,
          headers: {},
          body: typeof body === 'string' ? body : JSON.stringify(body),
        };
      },
    },
    files: {
      stat: async (path: string) => ({
        path,
        name: 'file',
        size: 1,
        mediaType: 'application/octet-stream',
        modifiedAt: '2026-12-01T10:00:00.000Z',
      }),
      read: async () => ({
        data: '',
        eof: true,
        size: 0,
        mediaType: 'application/octet-stream',
      }),
      write: async (params: { path: string }) => {
        writes.push({ path: params.path });
        return { path: params.path, size: 1 };
      },
      locate: async () => ({ path: '/workspace' }),
      attach: async (params: { path: string; name?: string; mediaType?: string }) => ({
        path: params.path,
        name: params.name ?? 'file',
        mediaType: params.mediaType ?? 'application/octet-stream',
        kind: 'file' as const,
        sizeBytes: 1,
        link: { source: 'thread' as const, threadId: 'thread-1', path: params.path },
      }),
    },
    log: {
      debug: async () => undefined,
      info: async () => undefined,
      warn: async () => undefined,
      error: async () => undefined,
    },
  };
  return { ctx: partial as AddonContext, calls, writes };
}

function wireOf(input: {
  id: string;
  labelIds?: string[];
  from: string;
  subject: string;
  snippet?: string;
  body?: string;
  attachment?: boolean;
}) {
  return {
    id: input.id,
    threadId: `thread-${input.id}`,
    labelIds: input.labelIds ?? ['INBOX'],
    snippet: input.snippet ?? '',
    payload: {
      mimeType: input.attachment ? 'multipart/mixed' : 'text/plain',
      headers: [
        { name: 'Subject', value: input.subject },
        { name: 'From', value: input.from },
        { name: 'Date', value: '2026-12-01T10:00:00.000Z' },
        { name: 'To', value: 'me@example.com' },
      ],
      ...(input.attachment
        ? {
            parts: [
              {
                partId: '0',
                mimeType: 'text/plain',
                body: { data: Buffer.from(input.body ?? '').toString('base64url') },
              },
              {
                partId: '1',
                filename: 'secret.pdf',
                mimeType: 'application/pdf',
                body: { attachmentId: 'att-1', size: 4 },
              },
            ],
          }
        : { body: { data: Buffer.from(input.body ?? '').toString('base64url') } }),
    },
  };
}

function tool(name: string) {
  const handler = gmailTools[name];
  if (handler === undefined) {
    throw new Error(`missing gmail tool: ${name}`);
  }
  return handler;
}

describe('gmail tools access filters', () => {
  test('search_messages hides blocked labels, senders and terms and excludes them in the Gmail query', async () => {
    const wires: Record<string, unknown> = {
      m1: wireOf({
        id: 'm1',
        labelIds: ['Label_blocked'],
        from: 'alice@ok.com',
        subject: 'Blocked label',
      }),
      m2: wireOf({ id: 'm2', from: 'CEO <ceo@example.com>', subject: 'Blocked sender' }),
      m3: wireOf({ id: 'm3', from: 'alice@ok.com', subject: 'Allowed' }),
      m4: wireOf({
        id: 'm4',
        from: 'news@ok.com',
        subject: 'Blocked term',
        snippet: 'salary review',
      }),
    };
    const harness = makeHarness({
      config: {
        blocked_labels: 'acct-1:Label_blocked',
        blocked_senders: 'ceo@example.com',
        blocked_terms: 'salary',
      },
      respond: (call) => {
        if (call.url.includes('/messages?')) {
          return { messages: [{ id: 'm1' }, { id: 'm2' }, { id: 'm3' }, { id: 'm4' }] };
        }
        const id = /\/messages\/([^?]+)\?/.exec(call.url)?.[1] ?? '';
        return wires[id];
      },
    });
    const result = (await tool('search_messages')(
      { query: 'from:alice', accountId: 'acct-1' },
      harness.ctx,
    )) as { messages: Array<{ id: string }> };
    expect(result.messages.map((message) => message.id)).toEqual(['m3']);
    const listCall = harness.calls.find((call) => call.url.includes('/messages?'));
    expect(listCall?.url).toContain(encodeURIComponent('from:alice -from:ceo@example.com -salary'));
  });

  test('a blocked account is denied before any Gmail request', async () => {
    const harness = makeHarness({
      config: { blocked_accounts: 'acct-1' },
      respond: () => ({}),
    });
    await expect(
      tool('search_messages')({ query: 'test', accountId: 'acct-1' }, harness.ctx),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
    await expect(
      tool('send_message')(
        { to: 'a@b.c', subject: 'Hi', body: 'Hello', accountId: 'acct-1' },
        harness.ctx,
      ),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
    expect(harness.calls).toEqual([]);
  });

  test('read_message denies a blocked message without returning its content', async () => {
    const harness = makeHarness({
      config: { blocked_labels: 'acct-1:Label_blocked' },
      respond: () =>
        wireOf({
          id: 'm1',
          labelIds: ['Label_blocked'],
          from: 'alice@ok.com',
          subject: 'Private',
          body: 'secret body',
        }),
    });
    let message = '';
    try {
      await tool('read_message')({ messageId: 'm1', accountId: 'acct-1' }, harness.ctx);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('blocked by the Gmail access filters');
    expect(message).not.toContain('secret body');
  });

  test('read_thread denies a thread when any message matches a blocked sender', async () => {
    const harness = makeHarness({
      config: { blocked_senders: 'ceo@example.com' },
      respond: () => ({
        id: 't1',
        messages: [
          wireOf({ id: 'm1', from: 'alice@ok.com', subject: 'Ok' }),
          wireOf({ id: 'm2', from: 'ceo@example.com', subject: 'Blocked' }),
        ],
      }),
    });
    await expect(
      tool('read_thread')({ threadId: 't1', accountId: 'acct-1' }, harness.ctx),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
  });

  test('save_attachment denies a blocked message before downloading or writing', async () => {
    const harness = makeHarness({
      config: { blocked_terms: 'confidential' },
      respond: () =>
        wireOf({
          id: 'm1',
          from: 'alice@ok.com',
          subject: 'Report',
          body: 'confidential report',
          attachment: true,
        }),
    });
    await expect(
      tool('save_attachment')(
        { messageId: 'm1', partId: '1', path: '/workspace/out.pdf', accountId: 'acct-1' },
        harness.ctx,
      ),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
    expect(harness.writes).toEqual([]);
    expect(harness.calls.some((call) => call.url.includes('/attachments/'))).toBe(false);
  });

  test('delete_message moves a message to Trash by default and permanently deletes on request', async () => {
    const harness = makeHarness({
      respond: (call) =>
        call.method === 'DELETE' ? {} : wireOf({ id: 'm1', from: 'alice@ok.com', subject: 'Old' }),
    });
    expect(
      await tool('delete_message')({ messageId: 'm1', accountId: 'acct-1' }, harness.ctx),
    ).toEqual({ ok: true, messageId: 'm1', permanent: false });
    expect(harness.calls.at(-1)).toEqual({
      url: 'https://www.googleapis.com/gmail/v1/users/me/messages/m1/trash',
      method: 'POST',
      accountId: 'acct-1',
    });
    expect(
      await tool('delete_message')(
        { messageId: 'm1', permanent: true, accountId: 'acct-1' },
        harness.ctx,
      ),
    ).toEqual({ ok: true, messageId: 'm1', permanent: true });
    expect(harness.calls.at(-1)).toEqual({
      url: 'https://www.googleapis.com/gmail/v1/users/me/messages/m1',
      method: 'DELETE',
      accountId: 'acct-1',
    });
  });

  test('delete_message denies a blocked message before any mutation', async () => {
    const harness = makeHarness({
      config: { blocked_labels: 'acct-1:Label_blocked' },
      respond: () =>
        wireOf({
          id: 'm1',
          labelIds: ['Label_blocked'],
          from: 'alice@ok.com',
          subject: 'Private',
        }),
    });
    await expect(
      tool('delete_message')({ messageId: 'm1', accountId: 'acct-1' }, harness.ctx),
    ).rejects.toMatchObject({ reason: 'permission_denied' });
    expect(harness.calls.filter((call) => call.method === 'DELETE')).toEqual([]);
    expect(harness.calls.some((call) => call.url.endsWith('/trash'))).toBe(false);
  });

  test('message action tool routes actions to the same operations', async () => {
    const harness = makeHarness({
      respond: (call) => {
        if (call.url.includes('/messages?')) {
          return { messages: [{ id: 'm1' }] };
        }
        if (call.method === 'DELETE') {
          return {};
        }
        return wireOf({ id: 'm1', from: 'alice@ok.com', subject: 'Hello', body: 'Hi' });
      },
    });
    const search = (await tool('message')(
      { action: 'search', query: 'from:alice', accountId: 'acct-1' },
      harness.ctx,
    )) as { messages: Array<{ id: string }> };
    expect(search.messages.map((message) => message.id)).toEqual(['m1']);
    const read = (await tool('message')(
      { action: 'read', messageId: 'm1', accountId: 'acct-1' },
      harness.ctx,
    )) as { message: { id: string } };
    expect(read.message.id).toBe('m1');
    expect(
      await tool('message')(
        { action: 'delete', messageId: 'm1', permanent: true, accountId: 'acct-1' },
        harness.ctx,
      ),
    ).toEqual({ ok: true, messageId: 'm1', permanent: true });
    await expect(tool('message')({ action: 'bogus' }, harness.ctx)).rejects.toMatchObject({
      reason: 'invalid_params',
    });
  });
});
