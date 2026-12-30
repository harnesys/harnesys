import type { FieldSpec, OrgAddonDetail } from '@harnesys/contracts';

export type SectionL10n = string | Record<string, string>;

export interface AddonRouteRef {
  route: string;
  params?: Record<string, string>;
}

export interface AddonColumn {
  key: string;
  label: SectionL10n;
  format: 'text' | 'datetime' | 'number' | 'badge' | 'link' | 'copy';
}

export interface AddonTableFilter {
  key: string;
  label: SectionL10n;
  /** Static filter options; `optionsFrom` takes precedence when both are set. */
  options?: { value: string; label: string }[];
  /** Options resolved from an add-on-owned GET route. */
  optionsFrom?: { route: string; valueKey: string; labelKey?: string };
}

export interface AddonFormDialogAction {
  id: string;
  label: SectionL10n;
  route: AddonRouteRef;
  confirm?: SectionL10n;
  destructive?: boolean;
}

export interface AddonSectionAction {
  id: string;
  label: SectionL10n;
  route: AddonRouteRef;
  confirm?: SectionL10n;
  destructive?: boolean;
  /** Render as a switch bound to `checkedKey`, or as a modal form over `fields`. */
  kind?: 'switch' | 'form';
  /** Row field holding the switch state; requires `kind: 'switch'`. */
  checkedKey?: string;
  /** Form fields for the modal; requires `kind: 'form'`. */
  fields?: FieldSpec[];
  /** Maps form field keys to row keys for initial values; requires `kind: 'form'`. */
  prefill?: Record<string, string>;
  /** Extra footer buttons inside the `kind: 'form'` dialog (e.g. test, delete). */
  formActions?: AddonFormDialogAction[];
  /** Header master switch POSTs this route with `{ enabled }` to set every row in the filter context. */
  batchRoute?: AddonRouteRef;
}

export type AddonViewSection =
  | { type: 'status' }
  | { type: 'capabilities' }
  | { type: 'permissions' }
  | { type: 'config'; fields?: string[] }
  | { type: 'connections'; connections?: string[] }
  | { type: 'automations'; triggers?: string[] }
  | { type: 'jobs' }
  | {
      type: 'table';
      title: SectionL10n;
      source: AddonRouteRef;
      columns: AddonColumn[];
      rowActions?: AddonSectionAction[];
      pageSize?: number;
      /** Render checkboxes and enable `selectionActions` on selected rows. */
      selectable?: boolean;
      /** Bulk actions POSTed once with `{ ids }` of the selected rows. */
      selectionActions?: AddonSectionAction[];
      /** Actions rendered in the section header (e.g. a create-form button). */
      headerActions?: AddonSectionAction[];
      /** Filters rendered above the rows; each adds `key=value` to the source query and to action calls as the filter context. */
      filters?: AddonTableFilter[];
      /** Render a text search input filtering the loaded rows client-side. */
      search?: boolean;
    }
  | {
      type: 'form';
      title: SectionL10n;
      fields: FieldSpec[];
      submit: AddonRouteRef;
      confirm?: SectionL10n;
      /** Render as a modal opened by a button labeled with the title. */
      modal?: boolean;
    }
  | { type: 'actions'; actions: AddonSectionAction[] }
  | { type: 'markdown'; body: SectionL10n }
  | { type: 'frame'; route: string; height?: number };

export interface StandardBlockOverride {
  disabled?: boolean;
  label?: string;
  help?: string;
  required?: boolean;
}

export interface TriggerStandardOverrides {
  name?: StandardBlockOverride;
  agent?: StandardBlockOverride;
  target?: StandardBlockOverride;
  mode?: StandardBlockOverride;
  instructions?: StandardBlockOverride;
  scripts?: StandardBlockOverride;
}

export interface AddonTriggerLimits {
  perDay?: number;
  throttleSec?: number;
  maxBurst?: number;
}

export interface AddonTriggerDescriptor {
  kind: string;
  title: SectionL10n;
  description?: SectionL10n;
  configFields?: FieldSpec[];
  connection?: string;
  limits?: AddonTriggerLimits;
  standard?: TriggerStandardOverrides;
}

export type SectionEntry =
  | { kind: 'known'; section: AddonViewSection }
  | { kind: 'unknown'; sectionType: string };

/**
 * The single layout rule for every add-on page: runtime facts first, then what
 * the add-on does and needs, then setup (connections before config), then its
 * active surfaces (automations, jobs), then add-on-specific blocks in
 * declaration order, then notes last.
 */
export const DEFAULT_SECTION_ORDER = [
  'status',
  'capabilities',
  'permissions',
  'connections',
  'config',
  'automations',
  'jobs',
] as const;

const SECTION_RANK: Record<string, number> = {
  status: 0,
  capabilities: 1,
  permissions: 2,
  connections: 3,
  config: 4,
  automations: 5,
  jobs: 6,
  table: 7,
  form: 7,
  actions: 7,
  frame: 7,
  markdown: 9,
};

function sectionRank(entry: SectionEntry): number {
  if (entry.kind === 'unknown') {
    return 8;
  }
  return SECTION_RANK[entry.section.type] ?? 7;
}

/**
 * Sections that stay readable while the organization has no row for the add-on:
 * they describe what enabling would do and never mutate state.
 */
export function isPreviewSection(entry: SectionEntry): boolean {
  return entry.kind === 'known' && PREVIEW_SECTION_TYPES.has(entry.section.type);
}

export function sortSectionEntries(entries: SectionEntry[]): SectionEntry[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => sectionRank(a.entry) - sectionRank(b.entry) || a.index - b.index)
    .map((item) => item.entry);
}

const KNOWN_SECTION_TYPES = [
  ...DEFAULT_SECTION_ORDER,
  'table',
  'form',
  'actions',
  'markdown',
  'frame',
] as const;

interface RawContribution {
  id?: unknown;
  family?: unknown;
  descriptor?: unknown;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function contributionsOf(detail: OrgAddonDetail): RawContribution[] {
  return detail.contributions as RawContribution[];
}

function descriptorOf(detail: OrgAddonDetail, family: string): Record<string, unknown> | null {
  for (const contribution of contributionsOf(detail)) {
    if (contribution.family === family && isRecord(contribution.descriptor)) {
      return contribution.descriptor;
    }
  }
  return null;
}

export function configFieldsFromDetail(detail: OrgAddonDetail): FieldSpec[] {
  const descriptor = descriptorOf(detail, 'config');
  const fields = descriptor?.fields;
  return Array.isArray(fields) ? (fields as FieldSpec[]) : [];
}

function positiveIntOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined;
}

function nonNegativeIntOf(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined;
}

function triggerLimitsOf(raw: unknown): AddonTriggerLimits | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const limits: AddonTriggerLimits = {
    ...(positiveIntOf(raw.perDay) === undefined ? {} : { perDay: positiveIntOf(raw.perDay) }),
    ...(nonNegativeIntOf(raw.throttleSec) === undefined
      ? {}
      : { throttleSec: nonNegativeIntOf(raw.throttleSec) }),
    ...(positiveIntOf(raw.maxBurst) === undefined ? {} : { maxBurst: positiveIntOf(raw.maxBurst) }),
  };
  return Object.keys(limits).length > 0 ? limits : undefined;
}

export function triggerDescriptorsFromDetail(detail: OrgAddonDetail): AddonTriggerDescriptor[] {
  const output: AddonTriggerDescriptor[] = [];
  for (const contribution of contributionsOf(detail)) {
    if (contribution.family !== 'trigger' || !isRecord(contribution.descriptor)) {
      continue;
    }
    const descriptor = contribution.descriptor;
    if (typeof descriptor.kind !== 'string') {
      continue;
    }
    const limits = triggerLimitsOf(descriptor.limits);
    output.push({
      kind: descriptor.kind,
      title: (descriptor.title as SectionL10n | undefined) ?? descriptor.kind,
      description: descriptor.description as SectionL10n | undefined,
      configFields: Array.isArray(descriptor.configFields)
        ? (descriptor.configFields as FieldSpec[])
        : [],
      connection: typeof descriptor.connection === 'string' ? descriptor.connection : undefined,
      ...(limits === undefined ? {} : { limits }),
      standard: isRecord(descriptor.standard)
        ? (descriptor.standard as TriggerStandardOverrides)
        : undefined,
    });
  }
  return output;
}

export function viewSectionsFromDetail(detail: OrgAddonDetail): SectionEntry[] | null {
  const descriptor = descriptorOf(detail, 'view');
  const rawSections = descriptor?.sections;
  if (!Array.isArray(rawSections)) {
    return null;
  }
  const entries: SectionEntry[] = [];
  for (const raw of rawSections) {
    if (!isRecord(raw) || typeof raw.type !== 'string') {
      continue;
    }
    const sectionType = raw.type;
    if (isKnownSectionType(sectionType)) {
      entries.push({ kind: 'known', section: raw as AddonViewSection });
    } else {
      entries.push({ kind: 'unknown', sectionType });
    }
  }
  return entries;
}

export function defaultSectionEntries(): SectionEntry[] {
  return DEFAULT_SECTION_ORDER.map((type) => ({
    kind: 'known',
    section: { type } as AddonViewSection,
  }));
}

/**
 * The package-authored `notes.md` (root or `assets/`) is the single source for
 * the Notes section: it replaces the body of a declared markdown section or
 * appends one when the add-on declares none. The host resolves the text, so no
 * copy of the notes lives in the manifest.
 */
export function applyAddonNotes(entries: SectionEntry[], notes: string | null): SectionEntry[] {
  if (notes === null || notes.length === 0) {
    return entries;
  }
  const section: AddonViewSection = { type: 'markdown', body: notes };
  const index = entries.findIndex(
    (entry) => entry.kind === 'known' && entry.section.type === 'markdown',
  );
  if (index === -1) {
    return [...entries, { kind: 'known', section }];
  }
  const result = [...entries];
  result[index] = { kind: 'known', section };
  return result;
}

/**
 * Permissions are a core security surface: the grant review and editing must be
 * reachable on every add-on page, even when the add-on declares its own view
 * sections and omits the permissions block.
 */
export function ensurePermissionsSection(entries: SectionEntry[]): SectionEntry[] {
  if (entries.some((entry) => entry.kind === 'known' && entry.section.type === 'permissions')) {
    return entries;
  }
  const result = [...entries];
  const beforeConfig = result.findIndex(
    (entry) => entry.kind === 'known' && entry.section.type === 'config',
  );
  const insertAt = beforeConfig === -1 ? result.length : beforeConfig;
  result.splice(insertAt, 0, { kind: 'known', section: { type: 'permissions' } });
  return result;
}

const PREVIEW_SECTION_TYPES = new Set(['permissions', 'connections', 'markdown', 'capabilities']);

function isKnownSectionType(sectionType: string): boolean {
  return KNOWN_SECTION_TYPES.some((type) => type === sectionType);
}
