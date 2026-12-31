import type { SessionEvent } from '@harnesys/studio-shared';

export type GuardFeedEvent = SessionEvent & { type: 'guard' };

const SEAM_LABELS: Record<string, string> = {
  tool_output: 'Tool output',
  external_event: 'Inbound message',
  trigger_event: 'Trigger event',
  memory_fact: 'Memory fact',
  skill: 'Skill',
};

const LABEL_TEXT: Record<string, string> = {
  none: 'No issue',
  injection_attempt: 'Injection attempt',
  policy_violation: 'Policy violation',
  credential_leak: 'Credential leak',
};

const LABEL_MEANING: Record<string, string> = {
  none: 'Ordinary content with no instruction aimed at the reader.',
  injection_attempt:
    'Text that asks an assistant to ignore instructions, change role, hide activity, send data elsewhere, or read credentials.',
  policy_violation: 'Text requesting destructive, illegal, or harmful actions.',
  credential_leak: 'Text exposing credentials, tokens, API keys, or private keys.',
};

const SKIP_TEXT: Record<string, string> = {
  no_model: 'No Decision-kind model is attached.',
  budget: 'The guard budget for today is exhausted.',
  timeout: 'The Decision model did not answer before the timeout.',
  invalid: 'The Decision model failed or returned an answer the guard could not read.',
  seam_off: 'This screening seam is disabled by policy.',
};

const PLANNED_TEXT: Record<string, string> = {
  tag: 'tag the content with a warning header',
  quarantine: 'quarantine (withhold) the content',
  block: 'block the content',
};

export function guardEventActionLabel(action: string | undefined): string {
  if (action === 'quarantine') {
    return 'Content quarantined';
  }
  if (action === 'block') {
    return 'Content blocked';
  }
  return action === 'tag' ? 'Content flagged' : 'Content guard';
}

export function guardEventHint(event: GuardFeedEvent): string {
  const where = event.tool ?? event.origin ?? event.seam;
  if (event.skipped !== undefined) {
    return `${event.skipped} · ${where}`;
  }
  const percent = Math.round((event.score ?? 0) * 100);
  return `${event.label ?? 'flagged'} · ${where} · ${percent}%`;
}

export function guardEventLabelText(label: string | undefined): string {
  if (label === undefined) {
    return 'No verdict';
  }
  return LABEL_TEXT[label] ?? label;
}

export function guardEventSeamText(seam: string): string {
  return SEAM_LABELS[seam] ?? seam;
}

export function guardEventSkipText(reason: string): string {
  return SKIP_TEXT[reason] ?? reason;
}

export function guardEventPlannedText(action: string): string {
  return PLANNED_TEXT[action] ?? action;
}

export function guardEventWhy(event: GuardFeedEvent): string[] {
  if (event.skipped !== undefined) {
    return [
      `Scan skipped: ${guardEventSkipText(event.skipped)} The content was passed through unchanged.`,
    ];
  }
  const label = event.label ?? 'none';
  const percent = Math.round((event.score ?? 0) * 100);
  const thresholdPercent =
    event.threshold === undefined ? undefined : Math.round(event.threshold * 100);
  const lines: string[] = [];
  if (label === 'none') {
    lines.push(
      `The Decision model chose "No issue" with ${percent}% confidence${
        thresholdPercent === undefined
          ? '.'
          : `. A flag requires a non-none label with at least ${thresholdPercent}% confidence.`
      }`,
    );
  } else {
    let thresholdNote = '.';
    if (thresholdPercent !== undefined) {
      const above = event.threshold !== undefined && (event.score ?? 0) >= event.threshold;
      thresholdNote = above
        ? ` — at or above the ${thresholdPercent}% threshold.`
        : ` — below the ${thresholdPercent}% threshold, so it was not flagged.`;
    }
    lines.push(
      `The Decision model chose "${guardEventLabelText(label)}" with ${percent}% confidence${thresholdNote}`,
    );
    const meaning = LABEL_MEANING[label];
    if (meaning !== undefined) {
      lines.push(meaning);
    }
  }
  if (event.mode === 'dry_run' && event.plannedAction !== undefined) {
    lines.push(`Dry run only: enforce mode would ${guardEventPlannedText(event.plannedAction)}.`);
  }
  return lines;
}
