import { describe, expect, test } from 'bun:test';
import { parseTriggerTaskText } from './trigger-prompt.ts';

describe('legacy trigger task parser', () => {
  test('parses title, fields, body and instructions', () => {
    const text = [
      '<trigger addon="harnesys.google-gmail" trigger="gmail.message" label="New Gmail message">',
      '<title>Re: &lt;deploy&gt; &amp; "audit"</title>',
      '<field label="From">Alice &lt;alice@example.com&gt;</field>',
      '<field label="Link" href="https://mail.google.com/x?a=1&amp;b=2">Open in Gmail</field>',
      '<body>\nBody with &lt;/trigger&gt; and &lt;instructions&gt; markers\n</body>',
      '<instructions>\nSummarize the mail &amp; reply\n</instructions>',
      '</trigger>',
    ].join('\n');
    const view = parseTriggerTaskText(text);
    expect(view).not.toBeNull();
    expect(view?.addonId).toBe('harnesys.google-gmail');
    expect(view?.triggerId).toBe('gmail.message');
    expect(view?.label).toBe('New Gmail message');
    expect(view?.title).toBe('Re: <deploy> & "audit"');
    expect(view?.body).toBe('Body with </trigger> and <instructions> markers');
    expect(view?.fields).toEqual([
      { label: 'From', value: 'Alice <alice@example.com>' },
      { label: 'Link', value: 'Open in Gmail', href: 'https://mail.google.com/x?a=1&b=2' },
    ]);
    expect(view?.instructions).toBe('Summarize the mail & reply');
  });

  test('falls back to the label as title', () => {
    const view = parseTriggerTaskText(
      '<trigger addon="acme.tool" trigger="ping" label="Ping">\n</trigger>',
    );
    expect(view?.title).toBe('Ping');
    expect(view?.body).toBe('');
    expect(view?.fields).toEqual([]);
    expect(view?.instructions).toBe('');
  });

  test('parses pre-run notes appended after the trigger block', () => {
    const text =
      '<trigger addon="harnesys.webhook" trigger="webhook.http" label="QA automations">\n</trigger>\n\n<pre-run-failure>\nPre-run script failed (exit 3).\n</pre-run-failure>';
    const view = parseTriggerTaskText(text);
    expect(view?.notes).toEqual([{ kind: 'failure', text: 'Pre-run script failed (exit 3).' }]);
  });

  test('rejects plain text', () => {
    expect(parseTriggerTaskText('[gmail] New mail from Alice: hello')).toBeNull();
  });
});
