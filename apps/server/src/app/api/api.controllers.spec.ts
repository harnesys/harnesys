import 'reflect-metadata';
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEFAULT_MAX_REQUEST_BODY_BYTES, getRouteTable, joinPaths } from '@harnesys/brix';
import {
  AGENT_PRESET_MAX_ARCHIVE_BYTES,
  AGENT_PRESET_MAX_BYTES,
  FEED_ATTACHMENT_MAX_BYTES,
} from '@harnesys/contracts';
import { MAX_UPLOAD_ARCHIVE_BYTES } from '../application/addons/packages/upload-install-archive.use-case.ts';
import { MAX_ISSUE_ATTACHMENT_BYTES } from '../domain/issue/issue-attachment.ts';
import { MAX_ATTACHMENT_BYTES } from '../domain/thread/attachment.ts';
import { API_CONTROLLERS } from './api.controllers.ts';
import { AddonRoutesController } from './rest/addon-routes.controller.ts';
import { AddonsPackagesController } from './rest/addons-packages.controller.ts';
import { ContentController } from './rest/content.controller.ts';
import { FeedsController } from './rest/feeds.controller.ts';
import { IssuesController } from './rest/issues.controller.ts';
import { OrgBackupController } from './rest/org-backup.controller.ts';
import { PresetsController } from './rest/presets.controller.ts';
import { SessionController } from './rest/session.controller.ts';
import { SourceGitController } from './rest/source-git.controller.ts';
import { SourceVcsController } from './rest/source-vcs.controller.ts';
import { ThreadAttachmentsController } from './rest/thread-attachments.controller.ts';
import { ThreadFilesController } from './rest/thread-files.controller.ts';

function exportedControllerNames(source: string): string[] {
  return [...source.matchAll(/export class (\w+Controller)\b/g)].flatMap((match) =>
    match[1] ? [match[1]] : [],
  );
}

function registeredControllerNames(): Set<string> {
  return new Set(API_CONTROLLERS.map((controller) => (controller as { name?: string }).name ?? ''));
}

function canonicalPath(path: string): string {
  return joinPaths(path)
    .split('/')
    .map((segment) => {
      if (!segment.startsWith(':')) {
        return segment;
      }
      const brace = segment.indexOf('{');
      return brace >= 0 ? `:${segment.slice(brace)}` : ':';
    })
    .join('/');
}

describe('API controller registration', () => {
  test('every REST controller file is registered in API_CONTROLLERS', () => {
    const restDir = join(import.meta.dir, 'rest');
    // Legacy proxy controller that is not part of the mounted API surface.
    const unmounted = new Set(['integration-routes.controller.ts']);
    const registered = registeredControllerNames();
    const missing = readdirSync(restDir)
      .filter((file) => file.endsWith('.controller.ts') && !unmounted.has(file))
      .flatMap((file) =>
        exportedControllerNames(readFileSync(join(restDir, file), 'utf8')).filter(
          (name) => !registered.has(name),
        ),
      );

    expect(missing).toEqual([]);
  });

  test('every registered (METHOD, path) route is unique across API_CONTROLLERS', () => {
    const seen = new Map<string, string>();
    const duplicates: string[] = [];

    for (const controller of API_CONTROLLERS) {
      for (const route of getRouteTable(controller)) {
        const key = `${route.method.toUpperCase()} ${canonicalPath(route.path)}`;
        const label = `${controller.name}.${route.handlerName}`;
        const existing = seen.get(key);
        if (existing !== undefined) {
          duplicates.push(`${key}: ${existing} vs ${label}`);
        } else {
          seen.set(key, label);
        }
      }
    }

    expect(duplicates).toEqual([]);
  });

  test('POST .../git/init is owned exclusively by SourceVcsController', () => {
    const vcsInit = getRouteTable(SourceVcsController).filter(
      (r) => r.method === 'POST' && r.path === '/orgs/:orgId/sources/:sourceId/git/init',
    );
    const gitInit = getRouteTable(SourceGitController).filter(
      (r) => r.method === 'POST' && r.path === '/orgs/:orgId/sources/:sourceId/git/init',
    );

    expect(vcsInit).toHaveLength(1);
    expect(vcsInit[0]?.handlerName).toBe('init');
    expect(gitInit).toHaveLength(0);
  });

  test('upload routes declare explicit @BodyLimit overrides while JSON routes use 1 MiB default', () => {
    expect(DEFAULT_MAX_REQUEST_BODY_BYTES).toBe(1 * 1024 * 1024);

    const routeLimitOf = (
      controller: (typeof API_CONTROLLERS)[number],
      handlerName: string,
    ): number | undefined => {
      const match = getRouteTable(controller).find((r) => r.handlerName === handlerName);
      expect(match).toBeDefined();
      return match?.bodyLimitBytes;
    };

    const headroom = 1024 * 1024;
    expect(routeLimitOf(OrgBackupController, 'restore')).toBe(64 * 1024 * 1024);
    expect(routeLimitOf(AddonsPackagesController, 'upload')).toBe(
      MAX_UPLOAD_ARCHIVE_BYTES + headroom,
    );
    expect(routeLimitOf(PresetsController, 'importFile')).toBe(
      AGENT_PRESET_MAX_ARCHIVE_BYTES + headroom,
    );
    expect(routeLimitOf(PresetsController, 'save')).toBe(AGENT_PRESET_MAX_BYTES + headroom);
    expect(routeLimitOf(PresetsController, 'replace')).toBe(AGENT_PRESET_MAX_BYTES + headroom);
    expect(routeLimitOf(ThreadAttachmentsController, 'uploadAttachment')).toBe(
      MAX_ATTACHMENT_BYTES + headroom,
    );
    expect(routeLimitOf(FeedsController, 'upload')).toBe(FEED_ATTACHMENT_MAX_BYTES + headroom);
    expect(routeLimitOf(IssuesController, 'upload')).toBe(MAX_ISSUE_ATTACHMENT_BYTES + headroom);
    expect(routeLimitOf(ContentController, 'write')).toBe(4 * 1024 * 1024);
    expect(routeLimitOf(ThreadFilesController, 'writeContent')).toBe(4 * 1024 * 1024);
    expect(routeLimitOf(AddonRoutesController, 'post')).toBe(8 * 1024 * 1024);
    expect(routeLimitOf(AddonRoutesController, 'put')).toBe(8 * 1024 * 1024);

    // Standard JSON endpoints stay on the 1 MiB default (no override).
    expect(routeLimitOf(SessionController, 'login')).toBeUndefined();
    expect(routeLimitOf(SessionController, 'initOwner')).toBeUndefined();
  });
});
