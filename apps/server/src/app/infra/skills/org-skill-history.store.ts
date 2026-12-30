import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { OrgSkillVersion, OrgSkillVersionSource } from '@harnesys/contracts';
import { OrgSkillVersionSchema as schema } from '@harnesys/contracts';
import type { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import type { CurrentSkillContent } from './org-skills.fs.ts';
import { sameSnapshot, sortFiles } from './org-skills.fs.ts';

const DIR_MODE = 0o700;
const HISTORY_DIR = 'skill-history';

export interface SnapshotMeta {
  actor: string;
  source: OrgSkillVersionSource;
  note?: string;
}

export class OrgSkillHistoryStore {
  constructor(private readonly layout: HostFsLayoutPort) {}

  readVersions(orgId: string, name: string): OrgSkillVersion[] {
    const dir = this.historyDir(orgId, name);
    if (!existsSync(dir)) {
      return [];
    }
    const versions: OrgSkillVersion[] = [];
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith('.json')) {
        continue;
      }
      try {
        const parsed = schema.parse(JSON.parse(readFileSync(join(dir, entry), 'utf8')));
        versions.push(parsed);
      } catch {}
    }
    return versions.sort((a, b) => a.version - b.version);
  }

  ensureHistory(orgId: string, name: string, current: CurrentSkillContent): void {
    const versions = this.readVersions(orgId, name);
    if (versions.length === 0) {
      this.appendSnapshot(orgId, name, current, { actor: 'system', source: 'baseline' });
      return;
    }
    const latest = versions.at(-1);
    if (latest !== undefined && !sameSnapshot(latest, current)) {
      this.appendSnapshot(orgId, name, current, {
        actor: 'system',
        source: 'manual',
        note: 'detected on-disk edit',
      });
    }
  }

  appendSnapshot(
    orgId: string,
    name: string,
    content: CurrentSkillContent,
    meta: SnapshotMeta,
  ): OrgSkillVersion {
    const dir = this.historyDir(orgId, name);
    mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    const existing = this.readVersions(orgId, name);
    const version = (existing.at(-1)?.version ?? 0) + 1;
    const snapshot: OrgSkillVersion = {
      version,
      createdAt: new Date().toISOString(),
      author: meta.actor,
      source: meta.source,
      description: content.description,
      ...(content.whenToUse !== undefined ? { whenToUse: content.whenToUse } : {}),
      ...(meta.note !== undefined && meta.note.length > 0 ? { note: meta.note } : {}),
      instructionsChars: content.instructions.length,
      fileCount: content.files.length,
      instructions: content.instructions,
      files: sortFiles(content.files),
    };
    writeFileSync(join(dir, `${version}.json`), JSON.stringify(snapshot, null, 2), 'utf8');
    return snapshot;
  }

  readVersion(orgId: string, name: string, version: number): OrgSkillVersion | undefined {
    if (!Number.isInteger(version) || version < 1) {
      return undefined;
    }
    const file = join(this.historyDir(orgId, name), `${version}.json`);
    if (!existsSync(file)) {
      return undefined;
    }
    try {
      return schema.parse(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return undefined;
    }
  }

  clear(orgId: string, name: string): void {
    rmSync(this.historyDir(orgId, name), { recursive: true, force: true });
  }

  private historyDir(orgId: string, name: string): string {
    return join(this.layout.orgDir(orgId), HISTORY_DIR, name);
  }
}
