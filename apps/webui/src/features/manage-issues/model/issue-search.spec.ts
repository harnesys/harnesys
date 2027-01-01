import { describe, expect, test } from 'bun:test';
import { issueMatchesSearch } from './issue-search';

const issue = {
  title: 'Fix Authentication Token',
  description: 'Login flow returns an expired session token',
};

describe('issueMatchesSearch', () => {
  test('matches title and description word prefixes across all terms', () => {
    expect(issueMatchesSearch(issue, 'auth')).toBe(true);
    expect(issueMatchesSearch(issue, 'TOKEN')).toBe(true);
    expect(issueMatchesSearch(issue, 'login expired')).toBe(true);
    expect(issueMatchesSearch(issue, 'auth invoice')).toBe(false);
    expect(issueMatchesSearch(issue, '')).toBe(true);
  });
});
