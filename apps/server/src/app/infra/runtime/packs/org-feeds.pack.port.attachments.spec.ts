import { beforeEach, describe, expect, test } from 'bun:test';
import { FEED_ATTACHMENT_MAX_BYTES } from '@harnesys/contracts';
import type { FeedsPackAttachmentInput } from 'harnesys';
import { CreateFeedUseCase } from '../../../application/feeds/create-feed.use-case.ts';
import type { OrgFeedsToolDeps } from '../../../application/feeds/feed-tools.holder.ts';
import {
  ALICE,
  MemoryFeedStore,
  ORG,
  RecordingNotifier,
} from '../../../application/feeds/feeds.use-case.fakes.ts';
import { feedBody, ruleWith } from '../../../application/feeds/feeds.use-case.fixtures.ts';
import { ListFeedsUseCase } from '../../../application/feeds/list-feeds.use-case.ts';
import { PublishFeedEntryUseCase } from '../../../application/feeds/publish-feed-entry.use-case.ts';
import { UploadFeedAttachmentUseCase } from '../../../application/feeds/upload-feed-attachment.use-case.ts';
import type { ActorRecord } from '../../../domain/actor/actor.ts';
import { FeedAttachmentStoragePort } from '../../../domain/feeds/feed-attachment-storage.port.ts';
import { WorkflowArtifactNotFoundException } from '../../../domain/workflow/run/workflow-run.errors.ts';
import type { WorkflowArtifactRecord } from '../../../domain/workflow/run/workflow-run.ts';
import { OrgFeedsPackPort } from './org-feeds.pack.port.ts';

const CREATED_AT = '2026-01-01T00:00:00.000Z';

const AGENT_ACTOR: ActorRecord = {
  id: 'actor-agent-1',
  orgId: ORG,
  kind: 'agent',
  refId: 'agent-1',
  displayName: 'Agent One',
  handle: null,
  avatar: null,
  color: null,
  status: 'active',
  listed: true,
  createdAt: CREATED_AT,
  updatedAt: CREATED_AT,
};

class MemoryAttachmentStorage extends FeedAttachmentStoragePort {
  readonly files = new Map<string, Uint8Array>();

  override async write(
    orgId: string,
    entryId: string,
    attachmentId: string,
    fileName: string,
    bytes: Uint8Array,
  ): Promise<string> {
    const path = `feeds/${entryId}/attachments/${attachmentId}/${fileName}`;
    this.files.set(`${orgId}:${path}`, new Uint8Array(bytes));
    return path;
  }

  override async read(orgId: string, relPath: string): Promise<Uint8Array | undefined> {
    const bytes = this.files.get(`${orgId}:${relPath}`);
    return bytes === undefined ? undefined : new Uint8Array(bytes);
  }

  override async removeOne(orgId: string, entryId: string, attachmentId: string): Promise<void> {
    const prefix = `${orgId}:feeds/${entryId}/attachments/${attachmentId}/`;
    for (const key of [...this.files.keys()]) {
      if (key.startsWith(prefix)) {
        this.files.delete(key);
      }
    }
  }
}

function artifactOf(patch: Partial<WorkflowArtifactRecord> = {}): WorkflowArtifactRecord {
  return {
    id: 'artifact-1',
    orgId: ORG,
    runId: 'run-1',
    name: 'report.json',
    storageRef: 'runs/run-1/artifacts/artifact-1.json',
    bytes: 11,
    contentType: 'application/json',
    retention: '30d',
    createdAt: CREATED_AT,
    ...patch,
  };
}

let store: MemoryFeedStore;
let notifier: RecordingNotifier;
let storage: MemoryAttachmentStorage;
let createFeed: CreateFeedUseCase;
let port: OrgFeedsPackPort;
let baseDeps: OrgFeedsToolDeps;
let actorResult: ActorRecord | null;
let actorCalls: Array<{ orgId: string; agentId: string }>;
let artifactCalls: Array<{ orgId: string; artifactId: string }>;
let artifacts: Map<string, { artifact: WorkflowArtifactRecord; bytes: Uint8Array }>;

beforeEach(async () => {
  store = new MemoryFeedStore();
  notifier = new RecordingNotifier();
  storage = new MemoryAttachmentStorage();
  createFeed = new CreateFeedUseCase(store, notifier);
  actorResult = AGENT_ACTOR;
  actorCalls = [];
  artifactCalls = [];
  artifacts = new Map();
  baseDeps = {
    listFeeds: new ListFeedsUseCase(store),
    publishEntry: new PublishFeedEntryUseCase(store, notifier),
    actors: {
      ensureAgentActor: async (orgId, agentId) => {
        actorCalls.push({ orgId, agentId });
        return actorResult !== null && actorResult.refId === agentId ? actorResult : null;
      },
    },
    uploadAttachment: new UploadFeedAttachmentUseCase(store, storage, notifier),
    workflowArtifacts: {
      readContent: async ({ orgId, artifactId }) => {
        artifactCalls.push({ orgId, artifactId });
        const found = artifacts.get(artifactId);
        if (found === undefined || found.artifact.orgId !== orgId) {
          throw new WorkflowArtifactNotFoundException(artifactId);
        }
        return found;
      },
    },
  };
  port = new OrgFeedsPackPort(baseDeps);
  await createFeed.execute({
    orgId: ORG,
    actorId: ALICE,
    canWrite: true,
    canManageShared: true,
    body: feedBody('org', ruleWith({ eventTypes: ['agent.post'] }), 'Agent reports'),
  });
  await createFeed.execute({
    orgId: ORG,
    actorId: AGENT_ACTOR.id,
    canWrite: true,
    canManageShared: false,
    body: feedBody('personal', ruleWith({ eventTypes: ['agent.post'] }), 'My reports'),
  });
});

describe('OrgFeedsPackPort attachments', () => {
  test('post uploads inline base64 attachments to the published entry', async () => {
    const bytes = new TextEncoder().encode('hello world');
    const dataBase64 = Buffer.from(bytes).toString('base64');
    const result = await port.post({
      orgId: ORG,
      agentId: 'agent-1',
      threadId: 'thread-1',
      title: 'With inline file',
      attachments: [
        { name: 'chart.png', mediaType: 'image/png', dataBase64 },
        { name: 'notes.txt', dataBase64 },
      ],
    });
    expect(result.attachmentCount).toBe(2);
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry?.attachments).toHaveLength(2);
    const chart = entry?.attachments.find((attachment) => attachment.name === 'chart.png');
    expect(chart).toMatchObject({
      name: 'chart.png',
      mediaType: 'image/png',
      sizeBytes: bytes.byteLength,
      kind: 'image',
      entryId: result.entryId,
    });
    expect(chart).toBeDefined();
    expect(chart === undefined ? undefined : storage.files.get(`${ORG}:${chart.path}`)).toEqual(
      bytes,
    );
    const notes = entry?.attachments.find((attachment) => attachment.name === 'notes.txt');
    expect(notes).toMatchObject({
      name: 'notes.txt',
      mediaType: 'application/octet-stream',
      kind: 'file',
    });
    expect(notifier.events.filter((event) => event.reason === 'entry-updated')).toHaveLength(4);
  });

  test('post promotes workflow artifacts by copying their bytes into feed storage', async () => {
    const artifactBytes = new TextEncoder().encode('{"ok":true}');
    artifacts.set('artifact-1', {
      artifact: artifactOf({ id: 'artifact-1', bytes: artifactBytes.byteLength }),
      bytes: artifactBytes,
    });
    const result = await port.post({
      orgId: ORG,
      agentId: 'agent-1',
      threadId: 'thread-1',
      title: 'With artifact',
      attachments: [
        { artifactId: 'artifact-1' },
        {
          artifactId: 'artifact-1',
          name: 'renamed.json',
          mediaType: 'application/custom+json',
        },
      ],
    });
    expect(artifactCalls).toEqual([
      { orgId: ORG, artifactId: 'artifact-1' },
      { orgId: ORG, artifactId: 'artifact-1' },
    ]);
    expect(result.attachmentCount).toBe(2);
    const entry = await store.findEntry(ORG, result.entryId);
    expect(entry?.attachments).toHaveLength(2);
    const promoted = entry?.attachments.find((attachment) => attachment.name === 'report.json');
    expect(promoted).toMatchObject({
      name: 'report.json',
      mediaType: 'application/json',
      sizeBytes: artifactBytes.byteLength,
      kind: 'file',
    });
    expect(
      promoted === undefined ? undefined : storage.files.get(`${ORG}:${promoted.path}`),
    ).toEqual(artifactBytes);
    const overridden = entry?.attachments.find((attachment) => attachment.name === 'renamed.json');
    expect(overridden).toMatchObject({
      name: 'renamed.json',
      mediaType: 'application/custom+json',
    });
    expect(
      overridden === undefined ? undefined : storage.files.get(`${ORG}:${overridden.path}`),
    ).toEqual(artifactBytes);
  });

  test('post rejects invalid base64, oversized and missing artifact attachments before publishing', async () => {
    notifier.events.length = 0;
    const post = (attachments: FeedsPackAttachmentInput[] | undefined) =>
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Bad attachments',
        ...(attachments !== undefined ? { attachments } : {}),
      });

    await expect(post([{ name: 'bad.bin', dataBase64: 'not base64!' }])).rejects.toThrow(
      /attachments\.0\.dataBase64/,
    );
    await expect(
      post([
        { name: 'ok.txt', dataBase64: 'aGk=' },
        { name: 'empty.bin', dataBase64: '====' },
      ]),
    ).rejects.toThrow(/attachments\.1\.dataBase64/);
    await expect(
      post([
        {
          name: 'big.bin',
          dataBase64: Buffer.alloc(FEED_ATTACHMENT_MAX_BYTES + 1, 1).toString('base64'),
        },
      ]),
    ).rejects.toThrow(/attachments\.0\.dataBase64.*max is/);
    artifacts.set('artifact-big', {
      artifact: artifactOf({ id: 'artifact-big', bytes: FEED_ATTACHMENT_MAX_BYTES + 1 }),
      bytes: new Uint8Array(FEED_ATTACHMENT_MAX_BYTES + 1),
    });
    await expect(post([{ artifactId: 'artifact-big' }])).rejects.toThrow(
      /attachments\.0\.artifactId.*max is/,
    );
    await expect(
      post([{ name: 'ok.txt', dataBase64: 'aGk=' }, { artifactId: 'missing' }]),
    ).rejects.toThrow(/attachments\.1\.artifactId.*workflow artifact not found/);
    await expect(post([{ artifactId: 'artifact-1' }])).rejects.toThrow(
      /attachments\.0\.artifactId.*workflow artifact not found/,
    );
    artifacts.set('artifact-other-org', {
      artifact: artifactOf({ id: 'artifact-other-org', orgId: 'org-other' }),
      bytes: new TextEncoder().encode('other'),
    });
    await expect(post([{ artifactId: 'artifact-other-org' }])).rejects.toThrow(
      /attachments\.0\.artifactId.*workflow artifact not found/,
    );

    expect(store.entries.size).toBe(0);
    expect(store.attachments.size).toBe(0);
    expect(storage.files.size).toBe(0);
    expect(notifier.events).toHaveLength(0);
  });

  test('post validates attachment shape and bounds with schema paths', async () => {
    const post = (attachments: unknown) =>
      port.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Bad attachment shape',
        attachments: attachments as never,
      });
    await expect(post('nope')).rejects.toThrow(/attachments/);
    await expect(
      post(Array.from({ length: 11 }, (_, index) => ({ artifactId: `artifact-${index}` }))),
    ).rejects.toThrow(/attachments/);
    await expect(post([{}])).rejects.toThrow(/attachments\.0/);
    await expect(post([{ name: 'x', dataBase64: 'aGk=', artifactId: 'a' }])).rejects.toThrow(
      /attachments\.0.*not both/,
    );
    await expect(post([{ dataBase64: 'aGk=' }])).rejects.toThrow(/attachments\.0\.name/);
    await expect(post([{ artifactId: '   ' }])).rejects.toThrow(/attachments\.0\.artifactId/);
    expect(store.entries.size).toBe(0);
  });

  test('post upload failure after publish reports the posted entry id', async () => {
    const failingPort = new OrgFeedsPackPort({
      ...baseDeps,
      uploadAttachment: {
        execute: async () => {
          throw new Error('disk full');
        },
      },
    });
    let caught: unknown;
    try {
      await failingPort.post({
        orgId: ORG,
        agentId: 'agent-1',
        threadId: 'thread-1',
        title: 'Upload fails',
        attachments: [{ name: 'file.txt', dataBase64: 'aGk=' }],
      });
    } catch (error) {
      caught = error;
    }
    expect(caught).toBeInstanceOf(Error);
    const message = caught instanceof Error ? caught.message : '';
    expect(message).toContain('disk full');
    expect(message).toContain('was posted');
    expect(store.entries.size).toBe(1);
    const entryId = [...store.entries.values()][0]?.id;
    expect(entryId).toBeDefined();
    expect(message).toContain(entryId ?? '');
  });
});
