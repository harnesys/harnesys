import { describe, expect, test } from 'bun:test';
import { inlineEntityText } from './inline-entity-node';

describe('inline entity text for the agent', () => {
  test('terminal chip carries the session id next to the name', () => {
    expect(inlineEntityText('terminal', 'build logs', 'ses-1')).toBe(
      '[build logs](entity:terminal:ses-1)',
    );
  });

  test('source, board, schedule, webhook, agent and thread chips carry their ids', () => {
    expect(inlineEntityText('source', 'webui', 'src-1')).toBe('[webui](entity:source:src-1)');
    expect(inlineEntityText('board', 'Roadmap', 'brd-1')).toBe('[Roadmap](entity:board:brd-1)');
    expect(inlineEntityText('schedule', 'nightly', 'sch-1')).toBe(
      '[nightly](entity:schedule:sch-1)',
    );
    expect(inlineEntityText('webhook', 'github', 'wh-1')).toBe('[github](entity:webhook:wh-1)');
    expect(inlineEntityText('agent', 'Ada', 'agt-1')).toBe('[Ada](entity:agent:agt-1)');
    expect(inlineEntityText('thread', 'Release notes', 'thr-1')).toBe(
      '[Release notes](entity:thread:thr-1)',
    );
  });

  test('brackets in the label stay inside a valid markdown link', () => {
    expect(inlineEntityText('thread', 'Fix [BUG] login', 'thr-2')).toBe(
      '[Fix \\[BUG\\] login](entity:thread:thr-2)',
    );
  });

  test('a chip without an id stays a bare name', () => {
    expect(inlineEntityText('board', 'Roadmap', '')).toBe('Roadmap');
  });

  test('a file chip with an uploaded href becomes a markdown link', () => {
    expect(inlineEntityText('file', 'src/Pasted [text].txt', 'thread-attachment:t:1')).toBe(
      '[Pasted \\[text\\].txt](thread-attachment:t:1)',
    );
  });

  test('skill chip stays a bare name', () => {
    expect(inlineEntityText('skill', 'plan', '')).toBe('plan');
  });

  test('mention chip serializes as an @handle', () => {
    expect(inlineEntityText('mention', 'ada-lovelace', 'user-1')).toBe('@ada-lovelace');
  });
});
