import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AgentPresetBody } from '@harnesys/contracts';
import { unzipSync } from 'fflate';
import { BUNDLED_ASSETS_ENV } from '../../../const.ts';
import { serializeAgentPresetArchive } from '../../domain/presets/agent-preset-format.ts';
import type { PresetRecord } from '../../domain/presets/preset-library.port.ts';
import {
  invalidPresetRowIds,
  planSystemPresets,
  readBundledPresets,
} from './system-presets-seed.ts';

const agentBody: AgentPresetBody = {
  agent: {
    name: 'Sample',
    role: 'worker',
    instructions: 'Do the work',
    config: { color: 'green', toolsJson: ['read_file'] },
    hooks: [],
    skills: ['custom-skill'],
    mcpServers: [],
    enabledPlugins: {},
    sources: [],
    secretNames: [],
    subagents: [],
  },
  skills: [
    {
      name: 'custom-skill',
      description: 'Custom skill',
      files: [{ path: 'SKILL.md', content: '---\nname: custom-skill\ndescription: c\n---\n' }],
    },
  ],
  mcpServers: [],
};

describe('planSystemPresets', () => {
  test('upserts bundled rows and deletes vanished system rows', () => {
    const bundle = [systemRecord('harnesys/lead')];
    const existing = [systemRecord('harnesys/lead'), systemRecord('harnesys/gone')];
    const plan = planSystemPresets(bundle, existing);
    expect(plan.upserts.map((record) => record.id)).toEqual(['harnesys/lead']);
    expect(plan.deletes).toEqual(['harnesys/gone']);
  });

  test('is idempotent', () => {
    const bundle = [systemRecord('harnesys/lead')];
    const first = planSystemPresets(bundle, []);
    const second = planSystemPresets(bundle, first.upserts);
    expect(second.upserts.map((record) => record.id)).toEqual(['harnesys/lead']);
    expect(second.deletes).toEqual([]);
  });
});

describe('invalidPresetRowIds', () => {
  test('flags legacy bodies that no longer match the preset schema', () => {
    const legacy = {
      id: 'local/genie',
      kind: 'agent',
      origin: 'user',
      version: '1.0.0',
      name: 'Genie',
      description: null,
      body: JSON.stringify({ name: 'Genie', role: 'chief-of-staff', instructions: 'old' }),
      author: null,
      installed_from: null,
      tags: '[]',
      created_at: '2026-01-01T00:00:00.000Z',
      updated_at: '2026-01-01T00:00:00.000Z',
    };
    const valid = {
      ...legacy,
      id: 'harnesys/genie',
      origin: 'system',
      body: JSON.stringify(agentBody),
    };
    expect(invalidPresetRowIds([legacy, valid])).toEqual(['local/genie']);
  });
});

describe('readBundledPresets', () => {
  const originalAssets = process.env[BUNDLED_ASSETS_ENV];
  const tempDirs: string[] = [];

  afterEach(() => {
    if (originalAssets === undefined) {
      delete process.env[BUNDLED_ASSETS_ENV];
    } else {
      process.env[BUNDLED_ASSETS_ENV] = originalAssets;
    }
    for (const dir of tempDirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('ships the Genie, Jarvis and Coder system presets in the new portable format', () => {
    delete process.env[BUNDLED_ASSETS_ENV];
    const records = readBundledPresets(noopLogger());
    expect(records.map((record) => record.id)).toEqual([
      'harnesys/coder',
      'harnesys/genie',
      'harnesys/jarvis',
    ]);
    const genie = records.find((record) => record.id === 'harnesys/genie');
    expect(genie?.body).toMatchObject({
      agent: {
        name: 'Genie',
        role: 'chief-of-staff',
      },
      skills: [],
      mcpServers: [],
    });
    if (genie?.body === undefined || !('agent' in genie.body)) {
      throw new Error('expected an agent preset');
    }
    expect(genie.body.agent.subagents).toHaveLength(12);
    expect(genie.body.agent.skills).toContain('harnesys-system');
    const jarvis = records.find((record) => record.id === 'harnesys/jarvis');
    if (jarvis?.body === undefined || !('agent' in jarvis.body)) {
      throw new Error('expected the Jarvis preset');
    }
    expect(jarvis.body.agent.name).toBe('Jarvis');
    expect(jarvis.body.agent.subagents).toHaveLength(12);
    const graph = jarvis.body.agent.config.graphJson as {
      nodes: Record<string, { type: string; model?: unknown; onError?: unknown }>;
    };
    expect(graph.nodes.route).toMatchObject({
      type: 'control:route',
      model: 'org-decision',
      onError: 'default',
    });
    const llmNodes = Object.values(graph.nodes).filter((node) => node.type === 'llm:generate');
    expect(new Set(llmNodes.map((node) => JSON.stringify(node.model))).size).toBeGreaterThan(1);
    for (const record of records) {
      expectPresetHasNoHandoffAndOnlyToolPolicies(record.body);
    }
  });

  test('reads a preset directory with packaged custom skills and skips invalid ones', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-bundled-presets-'));
    tempDirs.push(root);
    const agentsDir = join(root, 'presets', 'agents');
    writePresetDirectory(agentsDir, 'sample', {
      formatVersion: 1,
      kind: 'harnesys.agent-preset',
      slug: 'sample',
      version: '2.1.0',
      description: 'Sample preset',
      tags: ['demo'],
      agent: agentBody.agent,
      skills: [
        {
          name: 'custom-skill',
          description: 'Custom skill',
        },
      ],
      mcpServers: [],
    });
    mkdirSync(join(agentsDir, 'sample', 'skills', 'custom-skill'), { recursive: true });
    writeFileSync(
      join(agentsDir, 'sample', 'skills', 'custom-skill', 'SKILL.md'),
      '---\nname: custom-skill\ndescription: c\n---\n',
    );
    writePresetDirectory(agentsDir, 'wrong-folder', {
      formatVersion: 1,
      kind: 'harnesys.agent-preset',
      slug: 'other',
      version: '1.0.0',
      agent: agentBody.agent,
      skills: [],
      mcpServers: [],
    });
    process.env[BUNDLED_ASSETS_ENV] = root;

    const warnings: string[] = [];
    const records = readBundledPresets({
      warn: (details: unknown, message?: string) => {
        warnings.push(`${message ?? ''}:${JSON.stringify(details)}`);
      },
    } as never);

    expect(records.map((record) => record.id)).toEqual(['harnesys/sample']);
    expect(records[0]).toMatchObject({
      version: '2.1.0',
      description: 'Sample preset',
      tags: ['demo'],
    });
    expect(records[0]?.body).toEqual(agentBody);
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('does not match manifest slug');
  });

  test('an exported preset archive unpacked into assets/presets/agents becomes a system preset', () => {
    const root = mkdtempSync(join(tmpdir(), 'harnesys-unpacked-preset-'));
    tempDirs.push(root);
    const archive = serializeAgentPresetArchive(systemRecord('harnesys/sample', agentBody));
    for (const [name, bytes] of Object.entries(unzipSync(archive))) {
      const target = join(root, 'presets', 'agents', ...name.split('/'));
      mkdirSync(join(target, '..'), { recursive: true });
      writeFileSync(target, bytes);
    }
    process.env[BUNDLED_ASSETS_ENV] = root;

    const records = readBundledPresets(noopLogger());
    expect(records.map((record) => record.id)).toEqual(['harnesys/sample']);
    expect(records[0]?.body).toEqual(agentBody);
  });
});

function expectPresetHasNoHandoffAndOnlyToolPolicies(body: unknown): void {
  const agentBody = body as {
    agent?: { config?: { graphJson?: { nodes?: Record<string, { type?: string }> } } };
  };
  expect(
    Object.values(agentBody.agent?.config?.graphJson?.nodes ?? {}).some(
      (node) => node.type === 'control:handoff',
    ),
  ).toBe(false);
  const permissionMaps = collectPermissionMaps(body);
  expect(permissionMaps.length).toBeGreaterThan(0);
  for (const map of permissionMaps) {
    expect(Object.keys(map).length).toBeGreaterThan(0);
    for (const key of Object.keys(map)) {
      expect(key).toMatch(/^tool:[^:]+(?::.+)?$/);
    }
  }
}

function collectPermissionMaps(value: unknown, out: Array<Record<string, string>> = []) {
  if (Array.isArray(value)) {
    for (const item of value) {
      collectPermissionMaps(item, out);
    }
    return out;
  }
  if (typeof value !== 'object' || value === null) {
    return out;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (
      (key === 'permissionsJson' || key === 'permissions') &&
      typeof entry === 'object' &&
      entry !== null &&
      !Array.isArray(entry)
    ) {
      out.push(entry as Record<string, string>);
      continue;
    }
    collectPermissionMaps(entry, out);
  }
  return out;
}

function writePresetDirectory(root: string, name: string, manifest: Record<string, unknown>): void {
  const dir = join(root, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'preset.json'), JSON.stringify(manifest));
}

function noopLogger() {
  return { warn: () => undefined } as never;
}

function systemRecord(id: string, body: AgentPresetBody = agentBody): PresetRecord {
  return {
    id,
    kind: 'agent',
    origin: 'system',
    version: '1.0.0',
    name: 'Sample',
    description: null,
    body,
    author: null,
    installedFrom: null,
    tags: [],
    createdAt: '2026-10-20T00:00:00.000Z',
    updatedAt: '2026-10-20T00:00:00.000Z',
  };
}
