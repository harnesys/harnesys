// biome-ignore-all lint/style/noExcessiveLinesPerFile: file-backed A2A task store keeps persistence and push config methods together
import { randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { Injectable } from '@harnesys/brix';
import { HostFsLayoutPort } from '../../domain/machine/host-fs-layout.port.ts';
import {
  type A2AArtifact,
  type A2AMessage,
  type A2APart,
  type A2APushNotificationConfig,
  type A2ATask,
  type A2ATaskState,
  type A2ATaskStatus,
  agentMessage,
  isA2ATaskTerminal,
} from './types.ts';

const TASKS_FILE_NAME = 'tasks.json';
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;
export const A2A_MAX_TASKS_PER_ORG = 500;
const INTERRUPTED_MESSAGE =
  'Task was interrupted by server restart before it reached a terminal state';

export interface A2ATaskRecord {
  id: string;
  orgId: string;
  agentId: string;
  threadId: string;
  runId: string;
  contextId: string;
  state: A2ATaskState;
  statusMessage: A2AMessage | null;
  artifacts: A2AArtifact[];
  history: A2AMessage[];
  responseText: string;
  pendingAskId: string | null;
  pushConfigs: A2APushNotificationConfig[];
  createdAt: string;
  updatedAt: string;
}

interface TasksFile {
  version: 1;
  tasks: A2ATaskRecord[];
}

export function toA2ATask(
  record: A2ATaskRecord,
  historyLength?: number,
  options: { includeArtifacts?: boolean } = {},
): A2ATask {
  const status: A2ATaskStatus = {
    state: record.state,
    timestamp: record.updatedAt,
    ...(record.statusMessage === null ? {} : { message: record.statusMessage }),
  };
  const task: A2ATask = {
    id: record.id,
    contextId: record.contextId,
    status,
    createdAt: record.createdAt,
    lastModified: record.updatedAt,
  };
  if (options.includeArtifacts !== false && record.artifacts.length > 0) {
    task.artifacts = record.artifacts.map((artifact) => ({
      ...artifact,
      parts: artifact.parts.map((part) => ({ ...part })),
    }));
  }
  const history = historyOf(record.history, historyLength);
  if (history !== null) {
    task.history = history;
  }
  return task;
}

function historyOf(
  history: readonly A2AMessage[],
  historyLength: number | undefined,
): A2AMessage[] | null {
  if (historyLength === 0 || history.length === 0) {
    return null;
  }
  const selected =
    historyLength === undefined || history.length <= historyLength
      ? history
      : history.slice(history.length - historyLength);
  return selected.map((message) => ({
    ...message,
    parts: message.parts.map((part) => ({ ...part })),
  }));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function normalizePushConfig(raw: unknown): A2APushNotificationConfig | null {
  if (!isRecord(raw) || typeof raw.id !== 'string' || typeof raw.url !== 'string') {
    return null;
  }
  return {
    id: raw.id,
    taskId: typeof raw.taskId === 'string' ? raw.taskId : '',
    url: raw.url,
    ...(typeof raw.token === 'string' ? { token: raw.token } : {}),
    ...(isRecord(raw.authentication) ? { authentication: raw.authentication } : {}),
    ...(isRecord(raw.metadata) ? { metadata: raw.metadata } : {}),
  };
}

function storedMessage(raw: unknown): A2AMessage | null {
  if (
    !isRecord(raw) ||
    typeof raw.messageId !== 'string' ||
    (raw.role !== 'ROLE_USER' && raw.role !== 'ROLE_AGENT') ||
    !Array.isArray(raw.parts)
  ) {
    return null;
  }
  return {
    messageId: raw.messageId,
    role: raw.role,
    parts: raw.parts as A2APart[],
    ...(typeof raw.contextId === 'string' ? { contextId: raw.contextId } : {}),
    ...(typeof raw.taskId === 'string' ? { taskId: raw.taskId } : {}),
    ...(isRecord(raw.metadata) ? { metadata: raw.metadata } : {}),
  };
}

// biome-ignore lint/complexity/noExcessiveCognitiveComplexity: defensive parser for persisted task records
function parseTasksFile(raw: string): TasksFile {
  const parsed: unknown = JSON.parse(raw);
  if (!isRecord(parsed) || !Array.isArray(parsed.tasks)) {
    throw new Error('A2A task store is malformed');
  }
  const tasks: A2ATaskRecord[] = [];
  for (const entry of parsed.tasks) {
    if (
      !isRecord(entry) ||
      typeof entry.id !== 'string' ||
      typeof entry.orgId !== 'string' ||
      typeof entry.agentId !== 'string' ||
      typeof entry.threadId !== 'string' ||
      typeof entry.runId !== 'string' ||
      typeof entry.contextId !== 'string' ||
      typeof entry.state !== 'string'
    ) {
      throw new Error('A2A task store is malformed');
    }
    tasks.push({
      id: entry.id,
      orgId: entry.orgId,
      agentId: entry.agentId,
      threadId: entry.threadId,
      runId: entry.runId,
      contextId: entry.contextId,
      state: entry.state as A2ATaskState,
      statusMessage: storedMessage(entry.statusMessage),
      artifacts: Array.isArray(entry.artifacts) ? (entry.artifacts as A2AArtifact[]) : [],
      history: Array.isArray(entry.history) ? (entry.history as A2AMessage[]) : [],
      responseText: typeof entry.responseText === 'string' ? entry.responseText : '',
      pendingAskId: typeof entry.pendingAskId === 'string' ? entry.pendingAskId : null,
      pushConfigs: Array.isArray(entry.pushConfigs)
        ? entry.pushConfigs
            .map(normalizePushConfig)
            .filter((config): config is A2APushNotificationConfig => config !== null)
        : [],
      createdAt: typeof entry.createdAt === 'string' ? entry.createdAt : '',
      updatedAt: typeof entry.updatedAt === 'string' ? entry.updatedAt : '',
    });
  }
  return { version: 1, tasks };
}

function normalizeRecord(record: A2ATaskRecord): A2ATaskRecord {
  record.pendingAskId = record.pendingAskId ?? null;
  record.pushConfigs = record.pushConfigs ?? [];
  return record;
}

@Injectable()
export class A2ATaskStore {
  private readonly byOrg = new Map<string, Map<string, A2ATaskRecord>>();
  private readonly hydrated = new Set<string>();

  constructor(private readonly layout?: HostFsLayoutPort) {}

  private pathOf(orgId: string): string {
    if (this.layout === undefined) {
      throw new Error('A2A task store has no filesystem layout');
    }
    return join(this.layout.orgDataDir(orgId), 'a2a', TASKS_FILE_NAME);
  }

  // biome-ignore lint/complexity/noExcessiveCognitiveComplexity: lazy hydration also repairs interrupted tasks
  private ensureHydrated(orgId: string): Map<string, A2ATaskRecord> {
    const existing = this.byOrg.get(orgId);
    if (existing !== undefined && this.hydrated.has(orgId)) {
      return existing;
    }
    const map = existing ?? new Map<string, A2ATaskRecord>();
    let repaired = false;
    if (this.layout !== undefined && !this.hydrated.has(orgId)) {
      const path = this.pathOf(orgId);
      if (existsSync(path)) {
        const loaded = parseTasksFile(readFileSync(path, 'utf8'));
        const now = new Date().toISOString();
        for (const raw of loaded.tasks) {
          const task = normalizeRecord(raw);
          if (!isA2ATaskTerminal(task.state) && task.state !== 'TASK_STATE_INPUT_REQUIRED') {
            task.state = 'TASK_STATE_FAILED';
            task.statusMessage = agentMessage({
              text: INTERRUPTED_MESSAGE,
              contextId: task.contextId,
              taskId: task.id,
            });
            task.pendingAskId = null;
            task.updatedAt = now;
            repaired = true;
          }
          map.set(task.id, task);
        }
        if (map.size > A2A_MAX_TASKS_PER_ORG) {
          const sorted = [...map.values()].sort((left, right) => {
            const byTime = left.createdAt.localeCompare(right.createdAt);
            return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
          });
          for (const record of sorted.slice(0, map.size - A2A_MAX_TASKS_PER_ORG)) {
            map.delete(record.id);
          }
          repaired = true;
        }
      }
      this.hydrated.add(orgId);
    }
    this.byOrg.set(orgId, map);
    if (repaired) {
      this.write(orgId, map);
    }
    return map;
  }

  private write(orgId: string, tasks: Map<string, A2ATaskRecord>): void {
    if (this.layout === undefined) {
      return;
    }
    this.layout.ensureOrgDataDir(orgId);
    const path = this.pathOf(orgId);
    const dir = dirname(path);
    mkdirSync(dir, { recursive: true, mode: DIR_MODE });
    chmodSync(dir, DIR_MODE);
    const file: TasksFile = { version: 1, tasks: [...tasks.values()] };
    const tmpPath = `${path}.${process.pid}.${randomBytes(6).toString('hex')}.tmp`;
    writeFileSync(tmpPath, JSON.stringify(file, null, 2), { mode: FILE_MODE });
    chmodSync(tmpPath, FILE_MODE);
    renameSync(tmpPath, path);
  }

  private persist(orgId: string): void {
    const map = this.byOrg.get(orgId);
    if (map === undefined) {
      return;
    }
    this.write(orgId, map);
  }

  save(orgId: string): void {
    this.ensureHydrated(orgId);
    this.persist(orgId);
  }

  private enforceCap(orgId: string, map: Map<string, A2ATaskRecord>, keepId?: string): void {
    if (map.size <= A2A_MAX_TASKS_PER_ORG) {
      return;
    }
    const sorted = [...map.values()].sort((left, right) => {
      const byTime = left.createdAt.localeCompare(right.createdAt);
      return byTime !== 0 ? byTime : left.id.localeCompare(right.id);
    });
    const excess = map.size - A2A_MAX_TASKS_PER_ORG;
    let removed = 0;
    for (const record of sorted) {
      if (removed >= excess) {
        break;
      }
      if (record.id === keepId) {
        continue;
      }
      map.delete(record.id);
      removed += 1;
    }
    this.byOrg.set(orgId, map);
  }

  create(record: A2ATaskRecord): A2ATaskRecord {
    const normalized = normalizeRecord(record);
    const map = this.ensureHydrated(normalized.orgId);
    map.set(normalized.id, normalized);
    this.enforceCap(normalized.orgId, map, normalized.id);
    this.persist(normalized.orgId);
    return normalized;
  }

  get(orgId: string, agentId: string, taskId: string): A2ATaskRecord | undefined {
    const record = this.ensureHydrated(orgId).get(taskId);
    if (record === undefined || record.orgId !== orgId || record.agentId !== agentId) {
      return undefined;
    }
    return record;
  }

  findByContext(orgId: string, agentId: string, contextId: string): A2ATaskRecord | undefined {
    let match: A2ATaskRecord | undefined;
    for (const record of this.ensureHydrated(orgId).values()) {
      if (record.orgId === orgId && record.agentId === agentId && record.contextId === contextId) {
        match = record;
      }
    }
    return match;
  }

  list(orgId: string, agentId: string): A2ATaskRecord[] {
    return [...this.ensureHydrated(orgId).values()].filter(
      (record) => record.orgId === orgId && record.agentId === agentId,
    );
  }

  delete(orgId: string, agentId: string, taskId: string): boolean {
    const map = this.ensureHydrated(orgId);
    const record = map.get(taskId);
    if (record === undefined || record.orgId !== orgId || record.agentId !== agentId) {
      return false;
    }
    map.delete(taskId);
    this.persist(orgId);
    return true;
  }

  listPushConfigs(
    orgId: string,
    agentId: string,
    taskId: string,
  ): A2APushNotificationConfig[] | undefined {
    const record = this.get(orgId, agentId, taskId);
    return record === undefined ? undefined : record.pushConfigs;
  }

  upsertPushConfig(
    orgId: string,
    agentId: string,
    taskId: string,
    config: A2APushNotificationConfig,
  ): A2APushNotificationConfig | undefined {
    const record = this.get(orgId, agentId, taskId);
    if (record === undefined) {
      return undefined;
    }
    const existing = record.pushConfigs.findIndex((entry) => entry.id === config.id);
    if (existing >= 0) {
      record.pushConfigs[existing] = { ...config, taskId };
    } else {
      record.pushConfigs.push({ ...config, taskId });
    }
    this.persist(orgId);
    return { ...config, taskId };
  }

  deletePushConfig(
    orgId: string,
    agentId: string,
    taskId: string,
    configId: string,
  ): { taskFound: boolean; deleted: boolean } {
    const record = this.get(orgId, agentId, taskId);
    if (record === undefined) {
      return { taskFound: false, deleted: false };
    }
    const index = record.pushConfigs.findIndex((entry) => entry.id === configId);
    if (index < 0) {
      return { taskFound: true, deleted: false };
    }
    record.pushConfigs.splice(index, 1);
    this.persist(orgId);
    return { taskFound: true, deleted: true };
  }
}
