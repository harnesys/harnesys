import { describe, expect, test } from 'bun:test';
import { BACKGROUND_AGENT_ORIGIN } from './background-report.ts';
import { isIssueWakeText, threadWakeView } from './event-legacy.ts';
import { parseThreadEventText, THREAD_EVENT_KINDS, threadEventText } from './event-prompt.ts';
import { WEBHOOK_HUMAN_ORIGIN } from './webhook-prompt.ts';

const WORKFLOW_ID = '11111111-1111-4111-8111-111111111111';
const WORKFLOW_RUN_ID = '22222222-2222-4222-8222-222222222222';

describe('thread event prompt', () => {
  test('round-trips every section', () => {
    const text = threadEventText({
      kind: 'trigger',
      source: 'harnesys.google-gmail',
      code: 'gmail.message',
      badge: 'New Gmail message',
      at: '2026-11-29T19:37:13.649Z',
      title: 'Re: <deploy> & "audit"',
      fields: [
        { label: 'From', value: 'Alice <alice@example.com>' },
        { label: 'Link', value: 'Open in Gmail', href: 'https://mail.google.com/x?a=1&b=2' },
      ],
      body: 'Body with </event> and <instructions> markers',
      instructions: 'Summarize the mail & reply',
      notes: [{ kind: 'failure', text: 'Pre-run script failed (exit 3).' }],
    });
    const view = parseThreadEventText(text);
    expect(view).not.toBeNull();
    expect(view?.kind).toBe('trigger');
    expect(view?.source).toBe('harnesys.google-gmail');
    expect(view?.code).toBe('gmail.message');
    expect(view?.badge).toBe('New Gmail message');
    expect(view?.at).toBe('2026-11-29T19:37:13.649Z');
    expect(view?.title).toBe('Re: <deploy> & "audit"');
    expect(view?.body).toBe('Body with </event> and <instructions> markers');
    expect(view?.fields).toEqual([
      { label: 'From', value: 'Alice <alice@example.com>' },
      { label: 'Link', value: 'Open in Gmail', href: 'https://mail.google.com/x?a=1&b=2' },
    ]);
    expect(view?.instructions).toBe('Summarize the mail & reply');
    expect(view?.notes).toEqual([{ kind: 'failure', text: 'Pre-run script failed (exit 3).' }]);
  });

  test('keeps agent-visible payloads raw, escaping only reserved tags', () => {
    const text = threadEventText({
      kind: 'issue',
      code: 'id-1',
      title: 'Deploy & rollback',
      body: 'see <https://x.test?a=1&b=2> and run `npm ci`',
      notes: [{ kind: 'output', text: 'exit 0' }],
    });
    expect(text).toContain('see <https://x.test?a=1&b=2> and run `npm ci`');
    expect(text).toContain('<title>Deploy & rollback</title>');
    expect(parseThreadEventText(text)?.body).toBe('see <https://x.test?a=1&b=2> and run `npm ci`');
  });

  test('skips empty sections and fields', () => {
    const text = threadEventText({
      kind: 'issue',
      code: 'f59859c4-0000-0000-0000-000000000000',
      status: 'IN_PROGRESS',
      title: 'Wave 1',
      fields: [{ label: ' ', value: 'x' }],
      body: '   ',
    });
    expect(text).toBe(
      '<event kind="issue" code="f59859c4-0000-0000-0000-000000000000" status="IN_PROGRESS">\n<title>Wave 1</title>\n</event>',
    );
  });

  test('rejects unknown kinds and plain text', () => {
    expect(parseThreadEventText('<event kind="mystery">\n<title>x</title>\n</event>')).toBeNull();
    expect(parseThreadEventText('hello world')).toBeNull();
    expect(parseThreadEventText('<issue id="x">\nhi\n</issue>')).toBeNull();
  });

  test('maps the legacy issue block', () => {
    const view = threadWakeView(
      '<issue id="aaaa1111-2222-3333-4444-555555555555" status="IN_PROGRESS" priority="2" type="bug" board="News" reason="rule">\nНовости: Литва\n\nПакет: wave-1.json\n\nlabels: news\n</issue>',
    );
    expect(view?.kind).toBe('issue');
    expect(view?.code).toBe('aaaa1111-2222-3333-4444-555555555555');
    expect(view?.status).toBe('IN_PROGRESS');
    expect(view?.badge).toBe('rule');
    expect(view?.source).toBe('News');
    expect(view?.title).toBe('Новости: Литва');
    expect(view?.body).toBe('Пакет: wave-1.json\n\nlabels: news');
  });

  test('maps the legacy trigger block with trailing notes', () => {
    const view = threadWakeView(
      '<trigger addon="platform" trigger="subscription" label="Failed run → Genie triage">\n<title>platform:runs:failed</title>\n<field label="runId">63acd3a3</field>\n<body>\n{"runId":"63acd3a3"}\n</body>\n<instructions>\nTriage the run\n</instructions>\n</trigger>\n\n<pre-run-output>\nscript said hi\n</pre-run-output>',
    );
    expect(view?.kind).toBe('trigger');
    expect(view?.source).toBe('platform');
    expect(view?.code).toBe('subscription');
    expect(view?.badge).toBe('Failed run → Genie triage');
    expect(view?.title).toBe('platform:runs:failed');
    expect(view?.fields).toEqual([{ label: 'runId', value: '63acd3a3' }]);
    expect(view?.body).toBe('{"runId":"63acd3a3"}');
    expect(view?.instructions).toBe('Triage the run');
    expect(view?.notes).toEqual([{ kind: 'output', text: 'script said hi' }]);
  });

  test('maps legacy schedule and webhook dialects', () => {
    const schedule = threadWakeView('<schedule name="Nightly">\nRun the nightly job\n</schedule>');
    expect(schedule?.kind).toBe('schedule');
    expect(schedule?.badge).toBe('Nightly');
    expect(schedule?.body).toBe('Run the nightly job');

    const webhook = threadWakeView('[webhook:deploy] {"ok":true}', WEBHOOK_HUMAN_ORIGIN);
    expect(webhook?.kind).toBe('webhook');
    expect(webhook?.badge).toBe('deploy');
    expect(webhook?.body).toBe('{"ok":true}');
    expect(threadWakeView('[webhook:deploy] {"ok":true}')).toBeNull();
  });

  test('maps the legacy background report only via origin', () => {
    const text = 'Background agent **Crash Probe** (`b4b3b9f4`) finished.\n\noutput here';
    expect(threadWakeView(text)).toBeNull();
    const view = threadWakeView(text, BACKGROUND_AGENT_ORIGIN);
    expect(view?.kind).toBe('background');
    expect(view?.body).toBe(text);
  });

  test('isIssueWakeText recognizes both dialects', () => {
    expect(isIssueWakeText(threadEventText({ kind: 'issue', code: 'id-1', title: 'x' }))).toBe(
      true,
    );
    expect(isIssueWakeText('<issue id="id-1" status="NEW">\nx\n</issue>')).toBe(true);
    expect(isIssueWakeText('plain text')).toBe(false);
    expect(isIssueWakeText(undefined)).toBe(false);
  });

  test('round-trips the workflow wake event with UUID source/code and workflow metadata', () => {
    expect(THREAD_EVENT_KINDS).toContain('workflow');
    const text = threadEventText({
      kind: 'workflow',
      source: WORKFLOW_ID,
      code: WORKFLOW_RUN_ID,
      badge: 'Release & audit <main>',
      status: 'waiting_capacity',
      at: '2026-12-21T10:00:00.000Z',
      title: 'Release & audit <main>',
      fields: [
        { label: 'Workflow', value: 'Release & audit <main>' },
        { label: 'Run', value: WORKFLOW_RUN_ID },
      ],
      body: '',
    });
    expect(text).toContain(
      `<event kind="workflow" source="${WORKFLOW_ID}" code="${WORKFLOW_RUN_ID}" status="waiting_capacity" badge="Release &amp; audit &lt;main&gt;" at="2026-12-21T10:00:00.000Z">`,
    );
    const view = parseThreadEventText(text);
    expect(view).not.toBeNull();
    expect(view).toMatchObject({
      kind: 'workflow',
      source: WORKFLOW_ID,
      code: WORKFLOW_RUN_ID,
      badge: 'Release & audit <main>',
      status: 'waiting_capacity',
      at: '2026-12-21T10:00:00.000Z',
      title: 'Release & audit <main>',
      fields: [
        { label: 'Workflow', value: 'Release & audit <main>' },
        { label: 'Run', value: WORKFLOW_RUN_ID },
      ],
      body: '',
      instructions: '',
      notes: [],
    });
    expect(threadWakeView(text)).toEqual(view);
    expect(isIssueWakeText(text)).toBe(false);
  });

  test('rejects invalid workflow event blocks and unknown kinds', () => {
    expect(THREAD_EVENT_KINDS).not.toContain('workflowx');
    expect(
      parseThreadEventText('<event kind="workflowx" source="x" code="y">\n</event>'),
    ).toBeNull();
    expect(parseThreadEventText('<event kind="workflow" source="unterminated">')).toBeNull();
    expect(parseThreadEventText('<event source="x" code="y">\n</event>')).toBeNull();
    expect(parseThreadEventText('<workflow id="x">\n</workflow>')).toBeNull();
  });
});

test('renders legacy skill update decision text as a structured skill_update event', () => {
  const rejected = threadWakeView(
    '[Skill update rejected] agent:19aae — the owner rejected your proposal for skill "test-skill" (proposal ff793536-60d9-4f83-a998-5b3fe240d3e55). Owner comment: сделай короче Do not apply this change. If the feedback points to a better direction, propose a new update with skills action "propose_update"; otherwise acknowledge the decision briefly.',
  );
  expect(rejected?.kind).toBe('skill_update');
  expect(rejected?.status).toBe('rejected');
  expect(rejected?.badge).toBe('test-skill');
  expect(rejected?.title).toBe('Skill "test-skill" update rejected');
  expect(rejected?.fields).toContainEqual({ label: 'Owner comment', value: 'сделай короче' });
  expect(rejected?.body).not.toContain('Team member');
  const approved = threadWakeView(
    '[Skill update approved] agent:19aae — the owner approved your proposal for skill "test-skill" (proposal 2aed6034-b9f7-4343-86ab-5cc7be1ef25b); applied as version 2. The change is live for future runs.',
  );
  expect(approved?.kind).toBe('skill_update');
  expect(approved?.status).toBe('approved');
  expect(approved?.title).toBe('Skill "test-skill" updated to version 2');
});
