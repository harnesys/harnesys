import { describe, expect, test } from 'bun:test';
import { messageBlocked, parseAccessPolicy, withAccessExclusions } from './gmail-access.ts';

describe('Gmail access policy', () => {
  const policy = parseAccessPolicy({
    blocked_labels: 'acct-a:INBOX, acct-a:Label_7, acct-b:SPAM',
    blocked_senders: 'ceo@example.com, example.org, @other.net',
    blocked_terms: 'Confidential, salary',
  });

  test('blocks labels only in the account they are selected for', () => {
    const message = { labelIds: ['INBOX'], from: 'alice@ok.com', subject: 'Hi', snippet: 'Hi' };
    expect(messageBlocked(policy, 'acct-a', message)).toBe(true);
    expect(messageBlocked(policy, 'acct-b', message)).toBe(false);
    expect(messageBlocked(policy, undefined, message)).toBe(false);
    expect(messageBlocked(policy, 'acct-b', { ...message, labelIds: ['SPAM'] })).toBe(true);
  });

  test('blocks exact senders, domains and subdomains, and terms in any text part', () => {
    const base = { labelIds: ['UNREAD'], subject: 'Weekly', snippet: 'short', body: '' };
    expect(messageBlocked(policy, 'acct-a', { ...base, from: 'Boss <ceo@example.com>' })).toBe(
      true,
    );
    expect(messageBlocked(policy, 'acct-a', { ...base, from: 'x@mail.example.org' })).toBe(true);
    expect(messageBlocked(policy, 'acct-a', { ...base, from: 'x@notexample.org' })).toBe(false);
    expect(messageBlocked(policy, 'acct-a', { ...base, from: 'x@other.net' })).toBe(true);
    expect(
      messageBlocked(policy, 'acct-a', {
        ...base,
        from: 'noreply@ok.com',
        body: 'A SALARY discussion',
      }),
    ).toBe(true);
    expect(messageBlocked(policy, 'acct-a', { ...base, from: 'alice@ok.com' })).toBe(false);
  });

  test('adds Gmail query exclusions for blocked senders and terms', () => {
    const exclusions = parseAccessPolicy({
      blocked_senders: 'boss@example.com, example.org',
      blocked_terms: 'secret plan, salary',
    });
    expect(withAccessExclusions('from:alice', exclusions)).toBe(
      'from:alice -from:boss@example.com -from:example.org -"secret plan" -salary',
    );
  });
});
