import type {
  FeedEventDescriptor,
  FeedRule,
  FeedRuleMatcher,
  FeedSeverity,
  FeedTemplate,
} from '@harnesys/contracts';

export type FeedMatcherDimension = keyof FeedRuleMatcher;

export const FEED_MATCHER_DIMENSIONS: readonly {
  key: FeedMatcherDimension;
  label: string;
}[] = [
  { key: 'eventTypes', label: 'Event types' },
  { key: 'categories', label: 'Categories' },
  { key: 'severities', label: 'Severity' },
  { key: 'sourceIds', label: 'Sources' },
  { key: 'boardIds', label: 'Boards' },
  { key: 'workflowIds', label: 'Workflows' },
  { key: 'agentIds', label: 'Agents' },
  { key: 'actorIds', label: 'Actors' },
  { key: 'tags', label: 'Tags' },
];

export const FEED_SEVERITIES: readonly FeedSeverity[] = ['info', 'success', 'warning', 'error'];

export const FEED_SEVERITY_LABELS: Record<FeedSeverity, string> = {
  info: 'Info',
  success: 'Success',
  warning: 'Warning',
  error: 'Error',
};

export function emptyFeedMatcher(): FeedRuleMatcher {
  return {
    eventTypes: [],
    categories: [],
    severities: [],
    sourceIds: [],
    boardIds: [],
    workflowIds: [],
    agentIds: [],
    actorIds: [],
    tags: [],
  };
}

export function emptyFeedRule(): FeedRule {
  return { include: emptyFeedMatcher(), exclude: emptyFeedMatcher() };
}

function uniqueStrings(values: readonly string[] | undefined): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values ?? []) {
    const trimmed = value.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    result.push(trimmed);
  }
  return result;
}

function uniqueSeverities(values: readonly FeedSeverity[] | undefined): FeedSeverity[] {
  const seen = new Set<FeedSeverity>();
  const result: FeedSeverity[] = [];
  for (const value of values ?? []) {
    if (!FEED_SEVERITIES.includes(value) || seen.has(value)) {
      continue;
    }
    seen.add(value);
    result.push(value);
  }
  return result;
}

export function normalizeFeedMatcher(
  input: Partial<FeedRuleMatcher> | null | undefined,
): FeedRuleMatcher {
  return {
    eventTypes: uniqueStrings(input?.eventTypes),
    categories: uniqueStrings(input?.categories),
    severities: uniqueSeverities(input?.severities),
    sourceIds: uniqueStrings(input?.sourceIds),
    boardIds: uniqueStrings(input?.boardIds),
    workflowIds: uniqueStrings(input?.workflowIds),
    agentIds: uniqueStrings(input?.agentIds),
    actorIds: uniqueStrings(input?.actorIds),
    tags: uniqueStrings(input?.tags),
  };
}

export function normalizeFeedRule(input: Partial<FeedRule> | null | undefined): FeedRule {
  return {
    include: normalizeFeedMatcher(input?.include),
    exclude: normalizeFeedMatcher(input?.exclude),
  };
}

export function cloneFeedRule(rule: FeedRule): FeedRule {
  return normalizeFeedRule(rule);
}

export function ruleFromTemplate(template: FeedTemplate): FeedRule {
  return normalizeFeedRule(template.rules);
}

export function matcherValues(matcher: FeedRuleMatcher, dimension: FeedMatcherDimension): string[] {
  return [...matcher[dimension]];
}

export function toggleMatcherValue(
  matcher: FeedRuleMatcher,
  dimension: FeedMatcherDimension,
  value: string,
): FeedRuleMatcher {
  const current: readonly string[] = matcher[dimension];
  const next = current.includes(value)
    ? current.filter((entry) => entry !== value)
    : [...current, value];
  if (dimension === 'severities') {
    return { ...matcher, severities: uniqueSeverities(next as FeedSeverity[]) };
  }
  return { ...matcher, [dimension]: uniqueStrings(next) };
}

export function setMatcherValues(
  matcher: FeedRuleMatcher,
  dimension: FeedMatcherDimension,
  values: readonly string[],
): FeedRuleMatcher {
  if (dimension === 'severities') {
    return { ...matcher, severities: uniqueSeverities(values as FeedSeverity[]) };
  }
  return { ...matcher, [dimension]: uniqueStrings(values) };
}

export function addMatcherValue(
  matcher: FeedRuleMatcher,
  dimension: FeedMatcherDimension,
  value: string,
): FeedRuleMatcher {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return matcher;
  }
  if (dimension === 'severities') {
    if (!FEED_SEVERITIES.includes(trimmed as FeedSeverity)) {
      return matcher;
    }
    return toggleMatcherValue(matcher, dimension, trimmed);
  }
  if (matcher[dimension].includes(trimmed)) {
    return matcher;
  }
  return setMatcherValues(matcher, dimension, [...matcher[dimension], trimmed]);
}

export function removeMatcherValue(
  matcher: FeedRuleMatcher,
  dimension: FeedMatcherDimension,
  value: string,
): FeedRuleMatcher {
  return setMatcherValues(
    matcher,
    dimension,
    matcher[dimension].filter((entry) => entry !== value),
  );
}

export function countMatcherValues(matcher: FeedRuleMatcher): number {
  return FEED_MATCHER_DIMENSIONS.reduce(
    (total, dimension) => total + matcher[dimension.key].length,
    0,
  );
}

export function isEmptyMatcher(matcher: FeedRuleMatcher): boolean {
  return countMatcherValues(matcher) === 0;
}

export function isEmptyRule(rule: FeedRule): boolean {
  return isEmptyMatcher(rule.include) && isEmptyMatcher(rule.exclude);
}

export function activeDimensions(matcher: FeedRuleMatcher): FeedMatcherDimension[] {
  return FEED_MATCHER_DIMENSIONS.filter((dimension) => matcher[dimension.key].length > 0).map(
    (dimension) => dimension.key,
  );
}

/** Short human summary for feed cards and dialog headers. */
export function describeFeedRule(
  rule: FeedRule,
  events: readonly FeedEventDescriptor[] = [],
): string {
  const includeDims = activeDimensions(rule.include);
  const excludeDims = activeDimensions(rule.exclude);
  if (includeDims.length === 0 && excludeDims.length === 0) {
    return 'All activity';
  }
  const parts: string[] = [];
  if (includeDims.length === 0) {
    parts.push('All activity');
  } else {
    const eventsNames = new Map(events.map((event) => [event.type, event.title]));
    for (const dimension of includeDims) {
      const values = rule.include[dimension];
      if (dimension === 'eventTypes') {
        const labels = values.map((value) => eventsNames.get(value) ?? value);
        parts.push(labels.length <= 2 ? labels.join(', ') : `${labels.length} event types`);
      } else {
        const meta = FEED_MATCHER_DIMENSIONS.find((entry) => entry.key === dimension);
        const label = meta?.label ?? dimension;
        parts.push(`${label}: ${values.length}`);
      }
    }
  }
  if (excludeDims.length > 0) {
    parts.push(`${countMatcherValues(rule.exclude)} excluded`);
  }
  return parts.join(' · ');
}
