import { BACKGROUND_AGENT_ORIGIN } from './background-report.ts';
import {
  parseThreadEventText,
  type ThreadEventKind,
  type ThreadEventView,
} from './event-prompt.ts';
import { issueTaskAttrs, visibleIssueText } from './issue-prompt.ts';
import {
  isScheduledHumanText,
  scheduledTaskName,
  visibleScheduledText,
} from './schedule-prompt.ts';
import { parseTriggerTaskText } from './trigger-prompt.ts';
import { WEBHOOK_HUMAN_ORIGIN } from './webhook-prompt.ts';

const WEBHOOK_TEXT = /^\[webhook:([^\]]*)\]\s*([\s\S]*)$/;

export function threadWakeView(text: string, origin?: string): ThreadEventView | null {
  const direct = parseThreadEventText(text);
  if (direct !== null) {
    return direct;
  }
  return legacyThreadEventView(text, origin);
}

function legacyThreadEventView(text: string, origin?: string): ThreadEventView | null {
  return (
    issueLegacyView(text) ??
    triggerLegacyView(text) ??
    scheduleLegacyView(text) ??
    webhookLegacyView(text, origin) ??
    backgroundLegacyView(text, origin)
  );
}

export function isIssueWakeText(text: string | undefined): boolean {
  if (text === undefined) {
    return false;
  }
  const view = threadWakeView(text);
  return view !== null && view.kind === 'issue';
}

function emptyView(kind: ThreadEventKind): ThreadEventView {
  return {
    kind,
    source: '',
    code: '',
    status: '',
    badge: '',
    at: '',
    title: '',
    fields: [],
    body: '',
    instructions: '',
    notes: [],
  };
}

function issueLegacyView(text: string): ThreadEventView | null {
  const attrs = issueTaskAttrs(text);
  if (attrs === null) {
    return null;
  }
  const view = emptyView('issue');
  view.code = attrs.issueId ?? '';
  view.status = attrs.status ?? '';
  view.badge = attrs.reason ?? '';
  view.source = attrs.board ?? '';
  const lines = visibleIssueText(text).split('\n');
  view.title = (lines.shift() ?? '').trim();
  view.body = lines.join('\n').trim();
  return view;
}

function triggerLegacyView(text: string): ThreadEventView | null {
  const trigger = parseTriggerTaskText(text);
  if (trigger === null) {
    return null;
  }
  const view = emptyView('trigger');
  view.source = trigger.addonId;
  view.code = trigger.triggerId;
  view.badge = trigger.label;
  view.title = trigger.title;
  view.fields = trigger.fields;
  view.body = trigger.body;
  view.instructions = trigger.instructions;
  view.notes = trigger.notes;
  return view;
}

function scheduleLegacyView(text: string): ThreadEventView | null {
  if (!isScheduledHumanText(text)) {
    return null;
  }
  const view = emptyView('schedule');
  view.badge = scheduledTaskName(text) ?? '';
  view.body = visibleScheduledText(text).trim();
  return view;
}

function webhookLegacyView(text: string, origin: string | undefined): ThreadEventView | null {
  if (origin !== WEBHOOK_HUMAN_ORIGIN) {
    return null;
  }
  const match = text.match(WEBHOOK_TEXT);
  if (!match) {
    return null;
  }
  const view = emptyView('webhook');
  view.badge = (match[1] ?? '').trim();
  const payload = (match[2] ?? '').trim();
  view.body = payload === 'triggered' ? '' : payload;
  return view;
}

function backgroundLegacyView(text: string, origin: string | undefined): ThreadEventView | null {
  if (origin !== BACKGROUND_AGENT_ORIGIN) {
    return null;
  }
  const view = emptyView('background');
  view.body = text.trim();
  return view;
}
