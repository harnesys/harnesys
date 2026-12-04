import { describe, expect, test } from 'bun:test';
import type { AgentCapabilitiesView, PackOverride } from '@harnesys/studio-shared';
import type { ExplainEntry } from 'harnesys';
import {
  isSourceGranted,
  packConfigIssue,
  packGrantsForDraft,
  setSourceGrant,
  sourceToolRows,
} from './draft-overrides';

const SOURCE = 'pack:agents';

function entry(parts: Partial<ExplainEntry>): ExplainEntry {
  return {
    item: 'agents_create',
    kind: 'tool',
    source: SOURCE,
    status: 'granted',
    reason: '',
    ...parts,
  };
}

function view(entries: ExplainEntry[]): AgentCapabilitiesView {
  return {
    explain: entries,
    registry: entries.map((row) => ({ name: row.item, exposure: 'direct', source: row.source })),
    subagents: [],
  };
}

function row(entries: ExplainEntry[], override: PackOverride, ownsDisabledTools?: boolean) {
  const rows = sourceToolRows(view(entries), SOURCE, override, {
    ...(ownsDisabledTools === true ? { ownsDisabledTools: true } : {}),
  });
  const hit = rows.find((item) => item.name === 'agents_create');
  if (!hit) {
    throw new Error('row missing');
  }
  return hit;
}

describe('sourceToolRows ownership', () => {
  const savedOverrideDisabled = entry({
    status: 'disabled',
    reason: `${SOURCE} disabledTools override`,
  });

  test('owning pane renders saved override as togglable when the draft re-enables it', () => {
    const out = row([savedOverrideDisabled], {}, true);
    expect(out.disabled).toBe(false);
    expect(out.overridden).toBe(false);
  });

  test('owning pane keeps the draft switch off while the tool stays disabled', () => {
    const out = row([savedOverrideDisabled], { disabledTools: ['agents_create'] }, true);
    expect(out.disabled).toBe(true);
    expect(out.overridden).toBe(true);
  });

  test('non-owning pane keeps the saved disabled state frozen', () => {
    const out = row([savedOverrideDisabled], {}, false);
    expect(out.disabled).toBe(true);
  });

  test('mode and universe locks stay read-only in the owning pane', () => {
    const dropped = row(
      [entry({ status: 'dropped-by-mode', reason: 'mode:m1 disabledTools' })],
      {},
      true,
    );
    const denied = row([entry({ status: 'denied-by-universe', reason: 'collides' })], {}, true);
    expect(dropped.disabled).toBe(true);
    expect(denied.disabled).toBe(true);
  });

  test('foreign disabled reason is still draft-driven in the owning pane', () => {
    const out = row([entry({ status: 'disabled', reason: 'disabled in pack override' })], {}, true);
    expect(out.disabled).toBe(false);
  });

  test('allowlist-disabled rows stay frozen in the owning pane', () => {
    const out = row(
      [entry({ status: 'disabled', reason: 'not in agent tools allowlist' })],
      {},
      true,
    );
    expect(out.disabled).toBe(true);
  });

  test('misconfigured rows stay locked in the owning pane', () => {
    const out = row(
      [entry({ status: 'misconfigured', reason: 'invalid pack configuration: bad spec' })],
      {},
      true,
    );
    expect(out.disabled).toBe(true);
    expect(out.status).toBe('misconfigured');
    expect(out.reason).toContain('invalid pack configuration');
  });
});

describe('pack config issues', () => {
  test('per-pack and global issues expose their reasons', () => {
    const viewWithIssues: AgentCapabilitiesView = {
      explain: [
        entry({
          kind: 'pack',
          item: 'files',
          source: 'pack:files',
          status: 'misconfigured',
          reason: 'invalid pack configuration: spec must be an object',
        }),
      ],
      registry: [],
      subagents: [],
      issues: [
        { pack: 'files', reason: 'spec must be an object' },
        { pack: null, reason: 'packs must be an object' },
      ],
    };
    expect(packConfigIssue(viewWithIssues, 'files')).toBe('spec must be an object');
    expect(packConfigIssue(viewWithIssues, 'shell')).toBeUndefined();
  });
});

describe('pack grants for drafts', () => {
  test('legacy implicit defaults materialize core, files and shell', () => {
    const grants = packGrantsForDraft({ capabilities: {}, defaulted: true });
    expect(grants).toEqual({ core: {}, files: {}, shell: {} });
    expect(isSourceGranted(grants.core)).toBe(true);
    expect(isSourceGranted(grants.files)).toBe(true);
    expect(isSourceGranted(grants.shell)).toBe(true);
  });

  test('toggling one legacy default off keeps the other implicit defaults', () => {
    const grants = setSourceGrant(
      packGrantsForDraft({ capabilities: {}, defaulted: true }),
      'files',
      false,
    );
    expect(isSourceGranted(grants.core)).toBe(true);
    expect(isSourceGranted(grants.files)).toBe(false);
    expect(isSourceGranted(grants.shell)).toBe(true);
  });

  test('a legacy all-off map materializes full defaults before the first toggle', () => {
    const grants = packGrantsForDraft({ capabilities: { files: null }, defaulted: true });
    expect(isSourceGranted(grants.core)).toBe(true);
    expect(isSourceGranted(grants.files)).toBe(true);
    expect(isSourceGranted(grants.shell)).toBe(true);
    const toggled = setSourceGrant(grants, 'files', true);
    expect(isSourceGranted(toggled.core)).toBe(true);
    expect(isSourceGranted(toggled.files)).toBe(true);
    expect(isSourceGranted(toggled.shell)).toBe(true);
  });

  test('an explicit empty map stays empty, including core', () => {
    const grants = packGrantsForDraft({ capabilities: {}, defaulted: false });
    expect(grants).toEqual({});
    expect(isSourceGranted(grants.core)).toBe(false);
  });
});
