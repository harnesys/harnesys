import { describe, expect, test } from 'bun:test';
import { ADDON, addUser, ask, ORG, setup } from './transport-session.ask.fixtures.ts';

describe('TransportSessionAsk authority refusal', () => {
  test('an unlinked sender in a multi-person org is refused without deciding', async () => {
    const { env, approvals, calls, repo } = setup();
    await addUser(env, 'alice');
    await addUser(env, 'bob');
    const { ask: handler, executor } = ask(env, approvals, calls, repo);
    const outcome = await handler.tryAnswer({
      orgId: ORG,
      addonId: ADDON,
      provider: 'telegram',
      channel: 'chat-1',
      text: '1',
      from: { providerUserId: 'tg-unknown', displayName: 'Unknown' },
    });
    expect(outcome).toBe('refused');
    expect(executor.sessionCalls).toEqual([]);
    expect(calls.sent).toHaveLength(1);
    expect(calls.sent[0]?.text).toContain('Answer not applied');
    expect(calls.sent[0]?.text).toContain('https://app.test/o/org-1/inbox?approval=approval-1');
    expect(repo.remembered).toEqual(['out-1']);
    expect(repo.patches).toEqual([]);
  });

  test('an unlinked sender in a one-person org is attributed and answered', async () => {
    const { env, approvals, calls, repo } = setup();
    await addUser(env, 'alice');
    const { ask: handler, executor } = ask(env, approvals, calls, repo);
    const outcome = await handler.tryAnswer({
      orgId: ORG,
      addonId: ADDON,
      provider: 'telegram',
      channel: 'chat-1',
      text: '1',
    });
    expect(outcome).toBe('answered');
    expect(executor.sessionCalls).toHaveLength(1);
    expect(calls.sent).toEqual([]);
    expect(repo.patches).toEqual([
      {
        status: 'streaming',
        askId: null,
        askOptionsJson: null,
        updatedAt: expect.any(String),
      },
    ]);
  });
});
