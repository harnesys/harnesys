import { describe, expect, test } from 'bun:test';
import {
  agentPackDeclarations,
  hasExplicitPackDeclarations,
  packsFromConfig,
  toolsFromConfig,
} from './agent-pack-config.ts';

describe('agentPackDeclarations', () => {
  test('absent config keeps legacy defaults', () => {
    const parsed = agentPackDeclarations({});
    expect(parsed.explicit).toBe(false);
    expect(parsed.packs).toEqual({ core: {}, files: {}, shell: {} });
    expect(parsed.declarations).toEqual({ core: true, files: true, shell: true });
  });

  test('legacy empty maps keep defaults regardless of toolsJson', () => {
    for (const config of [
      { capabilitiesJson: {} },
      { capabilitiesJson: {}, toolsJson: [] },
      { capabilitiesJson: {}, toolsJson: ['read_file'] },
    ]) {
      const parsed = agentPackDeclarations(config);
      expect(parsed.explicit).toBe(false);
      expect(parsed.packs).toEqual({ core: {}, files: {}, shell: {} });
    }
  });

  test('legacy all-off maps keep defaults; the explicit marker keeps them off', () => {
    const legacy = agentPackDeclarations({ packs: { files: false, shell: null } });
    expect(legacy.explicit).toBe(false);
    expect(legacy.packs).toEqual({ core: {}, files: {}, shell: {} });
    expect(legacy.declarations).toEqual({ core: true, files: true, shell: true });

    const marked = agentPackDeclarations({
      packs: { files: false, shell: null },
      capabilitiesExplicit: true,
    });
    expect(marked.explicit).toBe(true);
    expect(marked.packs).toEqual({});
    expect(marked.declarations).toEqual({ files: false, shell: null });
  });

  test('legacy partial maps with an enabled pack are authoritative', () => {
    const parsed = agentPackDeclarations({ packs: { files: true, shell: null } });
    expect(parsed.explicit).toBe(true);
    expect(parsed.packs).toEqual({ files: {} });
    expect(parsed.declarations).toEqual({ files: {}, shell: null });
  });

  test('a mixed map enables only on assignments and preserves trims', () => {
    const parsed = agentPackDeclarations({
      capabilitiesJson: { files: { disabledTools: ['write_file'] }, shell: false, core: true },
      packs: { ignored: true },
    });
    expect(parsed.packs).toEqual({
      files: { disabledTools: ['write_file'] },
      core: {},
    });
    expect(parsed.declarations).toEqual({
      files: { disabledTools: ['write_file'] },
      shell: false,
      core: {},
    });
  });

  test('capabilitiesExplicit makes an empty or absent map authoritative', () => {
    const empty = agentPackDeclarations({ capabilitiesJson: {}, capabilitiesExplicit: true });
    expect(empty.explicit).toBe(true);
    expect(empty.packs).toEqual({});
    expect(empty.declarations).toEqual({});

    const absent = agentPackDeclarations({ capabilitiesExplicit: true });
    expect(absent.explicit).toBe(true);
    expect(absent.packs).toEqual({});
    expect(absent.declarations).toEqual({});

    const allOff = agentPackDeclarations({
      capabilitiesJson: { files: false, shell: null },
      capabilitiesExplicit: true,
    });
    expect(allOff.explicit).toBe(true);
    expect(allOff.packs).toEqual({});
    expect(allOff.declarations).toEqual({ files: false, shell: null });
  });

  test('hasExplicitPackDeclarations distinguishes the marker and legacy empty maps', () => {
    expect(hasExplicitPackDeclarations({ capabilitiesExplicit: true })).toBe(true);
    expect(hasExplicitPackDeclarations({ capabilitiesJson: { files: true } })).toBe(true);
    expect(hasExplicitPackDeclarations({})).toBe(false);
    expect(hasExplicitPackDeclarations({ capabilitiesJson: {} })).toBe(false);
    expect(hasExplicitPackDeclarations({ capabilitiesJson: {}, toolsJson: [] })).toBe(false);
    expect(hasExplicitPackDeclarations({ capabilitiesJson: { files: false } })).toBe(false);
  });

  test('invalid pack values are disabled with an issue and warning, never owner-disabled silently', () => {
    const warnings: string[] = [];
    const parsed = agentPackDeclarations(
      { capabilitiesJson: { files: { disabledTools: 'write_file' }, shell: 42 } },
      (reason) => warnings.push(reason),
    );
    expect(parsed.explicit).toBe(true);
    expect(parsed.packs).toEqual({});
    expect(parsed.declarations).toEqual({ files: null, shell: null });
    expect(parsed.issues).toHaveLength(2);
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toContain('packs.files');
    expect(warnings[0]).toContain('disabledTools');
    expect(warnings[1]).toContain('packs.shell');

    const legacy = agentPackDeclarations({ capabilitiesJson: { files: { disabledTools: 'x' } } });
    expect(legacy.packs).toEqual({});
    expect(legacy.issues).toHaveLength(1);
  });

  test('a non-object pack map is ignored with an issue and warning', () => {
    const warnings: string[] = [];
    const parsed = agentPackDeclarations({ capabilitiesJson: 'files' }, (reason) =>
      warnings.push(reason),
    );
    expect(parsed.explicit).toBe(true);
    expect(parsed.packs).toEqual({});
    expect(parsed.declarations).toEqual({});
    expect(parsed.issues).toEqual([{ pack: null, reason: 'must be an object; ignored' }]);
    expect(warnings).toEqual(['packs config: must be an object; ignored']);
  });

  test('packsFromConfig reads the same declaration source with capabilitiesJson precedence', () => {
    expect(packsFromConfig({ capabilitiesJson: { files: true }, packs: { shell: false } })).toEqual(
      { files: {} },
    );
  });
});

describe('toolsFromConfig', () => {
  test('absent tools leaves the allowlist undefined', () => {
    expect(toolsFromConfig({})).toBeUndefined();
  });

  test('toolsJson wins over the legacy tools key and canonicalizes aliases', () => {
    expect(
      toolsFromConfig({ toolsJson: ['Bash', 'shell', 'Read'], tools: ['write_file'] }),
    ).toEqual(['shell', 'read_file']);
  });

  test('malformed tools fail closed to an empty allowlist with a warning', () => {
    const warnings: string[] = [];
    expect(toolsFromConfig({ toolsJson: ['read_file', 42] }, (why) => warnings.push(why))).toEqual(
      [],
    );
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('tools config ignored');
    expect(toolsFromConfig({ toolsJson: 'read_file' })).toEqual([]);
  });

  test('a legacy tools array is read when toolsJson is absent', () => {
    expect(toolsFromConfig({ tools: ['read_file', ''] })).toEqual([]);
    expect(toolsFromConfig({ tools: ['read_file'] })).toEqual(['read_file']);
  });
});
