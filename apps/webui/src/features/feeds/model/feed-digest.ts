import type { FeedBlock, FeedEntry, FeedTone } from '@harnesys/contracts';

export interface DigestMetric {
  label: string;
  value: string;
  hint?: string;
}

export interface DigestField {
  label: string;
  value: string;
  href?: string;
}

export type DigestSectionKind = 'issues' | 'approvals' | 'failed' | 'completed' | 'other';

export interface DigestSection {
  kind: DigestSectionKind;
  title: string;
  fields: DigestField[];
  total?: number;
}

export interface DigestView {
  status?: { label: string; tone: FeedTone };
  metrics: DigestMetric[];
  sections: DigestSection[];
}

const METRIC_LABEL: Record<Exclude<DigestSectionKind, 'other'>, string> = {
  issues: 'Open issues',
  approvals: 'Pending approvals',
  failed: 'Failed runs (24h)',
  completed: 'Completed (24h)',
};

const SECTION_TITLE: Record<Exclude<DigestSectionKind, 'other'>, string> = {
  issues: 'Open issues',
  approvals: 'Pending approvals',
  failed: 'Failed runs (24h)',
  completed: 'Completed (24h)',
};

const STATUS_PRIORITY_VALUE = /^[^·]+ · \d+$/;
const EVENT_VALUE = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+\s+·/i;

function kindFromTitle(title: string): DigestSectionKind {
  const lower = title.toLowerCase();
  if (lower.includes('approval')) {
    return 'approvals';
  }
  if (lower.includes('issue')) {
    return 'issues';
  }
  if (lower.includes('fail') || lower.includes('error')) {
    return 'failed';
  }
  if (lower.includes('complet')) {
    return 'completed';
  }
  return 'other';
}

function inferKindFromFields(fields: readonly DigestField[]): DigestSectionKind | undefined {
  if (fields.length === 0) {
    return undefined;
  }
  if (fields.every((field) => STATUS_PRIORITY_VALUE.test(field.value))) {
    return 'issues';
  }
  const hasEventValues = fields.every((field) => EVENT_VALUE.test(field.value));
  const labelText = fields
    .map((field) => field.label)
    .join(' ')
    .toLowerCase();
  if (hasEventValues) {
    if (/\b(failed|failure|error|cancelled)\b/.test(labelText)) {
      return 'failed';
    }
    if (/\b(completed|approved|decided|closed|success)\b/.test(labelText)) {
      return 'completed';
    }
  }
  if (fields.every((field) => field.label.toLowerCase().startsWith('approval'))) {
    return 'approvals';
  }
  return undefined;
}

function metricTotal(
  metrics: readonly DigestMetric[],
  kind: DigestSectionKind,
): number | undefined {
  if (kind === 'other') {
    return undefined;
  }
  const metric = metrics.find((item) => item.label === METRIC_LABEL[kind]);
  if (!metric) {
    return undefined;
  }
  const total = Number(metric.value);
  return Number.isFinite(total) ? total : undefined;
}

export function buildDigestView(entry: FeedEntry): DigestView {
  const metrics = entry.blocks.flatMap((block) => (block.type === 'metrics' ? block.items : []));
  const statusBlock = entry.blocks.find((block) => block.type === 'status');
  const status =
    statusBlock?.type === 'status'
      ? { label: statusBlock.label, tone: statusBlock.tone }
      : undefined;
  const fieldBlocks: Array<Extract<FeedBlock, { type: 'fields' }>> = [];
  for (const block of entry.blocks) {
    if (block.type === 'fields') {
      fieldBlocks.push(block);
    }
  }

  const drafts = fieldBlocks.map((block) => {
    const explicitKind = block.title ? kindFromTitle(block.title) : undefined;
    const inferredKind = block.title ? undefined : inferKindFromFields(block.fields);
    return {
      block,
      kind: explicitKind ?? inferredKind,
      explicitTitle: block.title,
    };
  });

  const usedKinds = new Set(drafts.map((draft) => draft.kind).filter(Boolean));
  const unresolved = drafts.filter((draft) => draft.kind === undefined);
  for (let index = 0; index < unresolved.length; index += 1) {
    const draft = unresolved[index];
    if (!draft) {
      continue;
    }
    if (unresolved.length >= 2) {
      draft.kind = index === 0 ? 'failed' : 'completed';
      continue;
    }
    const candidates = (['failed', 'completed'] as const).filter(
      (kind) => !usedKinds.has(kind) && (metricTotal(metrics, kind) ?? 0) > 0,
    );
    draft.kind = candidates.length === 1 ? candidates[0] : 'other';
  }

  const sections: DigestSection[] = drafts.map((draft) => {
    const kind = draft.kind ?? 'other';
    let title = draft.explicitTitle;
    if (!title) {
      if (kind === 'approvals') {
        title = 'Approvals';
      } else if (kind === 'other') {
        title = 'More activity';
      } else {
        title = SECTION_TITLE[kind];
      }
    }
    return {
      kind,
      title,
      fields: draft.block.fields,
      total: metricTotal(metrics, kind),
    };
  });

  return { status, metrics, sections };
}
