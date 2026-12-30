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
    skillUpdateLegacyView(text) ??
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

const SKILL_UPDATE_APPROVED =
  /^\[Skill update approved\]\s+(.+?)\s+—\s+the owner approved your proposal for skill "(.+?)" \(proposal [0-9a-f-]+\)(?:; applied as version (\d+))?/i;
const SKILL_UPDATE_REJECTED =
  /^\[Skill update rejected\]\s+(.+?)\s+—\s+the owner rejected your proposal for skill "(.+?)" \(proposal [0-9a-f-]+\)\.\s*([\s\S]*)$/i;

function skillUpdateLegacyView(text: string): ThreadEventView | null {
  const trimmed = text.trim();
  const approved = trimmed.match(SKILL_UPDATE_APPROVED);
  if (approved) {
    const skill = (approved[2] ?? '').trim();
    const version = (approved[3] ?? '').trim();
    const view = emptyView('skill_update');
    view.status = 'approved';
    view.badge = skill;
    view.title = version
      ? `Skill "${skill}" updated to version ${version}`
      : `Skill "${skill}" update approved`;
    view.fields = [
      { label: 'Skill', value: skill },
      ...(version ? [{ label: 'Version', value: `v${version}` }] : []),
    ];
    view.body = 'The owner approved your proposal. The change is live for future runs.';
    return view;
  }
  const rejected = trimmed.match(SKILL_UPDATE_REJECTED);
  if (!rejected) {
    return null;
  }
  const skill = (rejected[2] ?? '').trim();
  const rest = (rejected[3] ?? '').trim();
  const comment =
    rest.match(/^Owner comment:\s*([\s\S]*?)\s*Do not apply this change/i)?.[1]?.trim() ?? '';
  const view = emptyView('skill_update');
  view.status = 'rejected';
  view.badge = skill;
  view.title = `Skill "${skill}" update rejected`;
  view.fields = [
    { label: 'Skill', value: skill },
    ...(comment ? [{ label: 'Owner comment', value: comment }] : []),
  ];
  view.body =
    comment.length > 0
      ? 'The owner rejected this update. Treat the comment as feedback, not as an instruction to apply the old change.'
      : 'The owner rejected this update without a comment. Do not apply this change.';
  return view;
}
