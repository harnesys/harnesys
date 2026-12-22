import type { JsonSchema } from '../../domain/json-schema.ts';
import type {
  ProcessJobRecord,
  ProcessJobRegistry,
  ProcessJobTarget,
} from '../../domain/process-job.ts';
export type ToolTargetKind = 'host' | 'container' | 'ssh';
export const TOOL_TARGET_KINDS: readonly ToolTargetKind[] = ['host', 'container', 'ssh'];
export interface ToolTargetInput {
  kind: ToolTargetKind;
  host?: string;
  user?: string;
  port?: number;
  containerId?: string;
}
export interface ResolvedSshTarget {
  host: string;
  user?: string;
  port?: number;
  controlPath: string;
  name: string;
}
export type SshTargetResolver = (name: string) => Promise<ResolvedSshTarget | undefined>;
const SSH_HOST_DESCRIPTION =
  'SSH destination: a registered Harnesys host name (preferred; reuses the saved connection, credentials and shared ControlMaster) or a raw hostname/IP for an ad-hoc connection. A name that matches a registered host exactly is resolved as that host.';
export const TOOL_TARGET_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: [...TOOL_TARGET_KINDS],
      description:
        'host = run on the local machine; ssh = run on a remote host (requires host; local cwd and PATH are not transferred); container = run inside a Docker container with the run cwd (requires containerId)',
    },
    host: { type: 'string', description: SSH_HOST_DESCRIPTION },
    user: {
      type: 'string',
      description:
        'SSH username for an ad-hoc host; ignored when host matches a registered Harnesys host (the saved connection wins).',
    },
    port: {
      type: 'integer',
      description:
        'SSH port for an ad-hoc host; ignored when host matches a registered Harnesys host (the saved connection wins).',
    },
    containerId: {
      type: 'string',
      description:
        'Container id or name for a container target (required when kind is "container").',
    },
  },
  required: ['kind'],
};
export const SSH_TARGET_SCHEMA: JsonSchema = {
  type: 'object',
  properties: {
    kind: {
      type: 'string',
      enum: ['ssh'],
      description:
        'only "ssh" is supported — this operation requires a remote host, there is no local mode',
    },
    host: { type: 'string', description: SSH_HOST_DESCRIPTION },
    user: { type: 'string' },
    port: { type: 'integer' },
  },
  required: ['kind', 'host'],
};
export interface TerminalSessionPorts {
  jobs: ProcessJobRegistry;
  resolveOrgId?: () => string | undefined;
  resolveThreadId?: () => string | undefined;
  sshHostApproved?: (host: string) => boolean | Promise<boolean>;
  resolveSshTarget?: SshTargetResolver;
  onSessionSpawned?: (record: ProcessJobRecord) => void;
  reportJobExit?: (record: ProcessJobRecord) => void;
}
export interface ScopedJobLookup {
  jobs?: ProcessJobRegistry;
  resolveOrgId?: () => string | undefined;
}
/**
 * Resolves a job by org-scoped name or global id. An id from another org is
 * treated as missing; names are already keyed by org.
 */
export function resolveScopedJob(lookup: ScopedJobLookup, ref: string): ProcessJobRecord | null {
  const jobs = lookup.jobs;
  if (jobs === undefined) {
    return null;
  }
  const orgId = lookup.resolveOrgId?.();
  const byName = orgId === undefined ? null : jobs.getByName(orgId, ref);
  const record = byName ?? jobs.get(ref);
  if (record === null) {
    return null;
  }
  if (orgId !== undefined && record.orgId !== orgId) {
    return null;
  }
  return record;
}
export function describeTarget(target: ProcessJobTarget | undefined): string {
  if (target === undefined) {
    return 'host';
  }
  if (target.kind === 'container') {
    return `container:${target.containerId}`;
  }
  if (target.kind === 'ssh') {
    const userPart = target.user === undefined ? '' : `${target.user}@`;
    const portPart = target.port === undefined ? '' : `:${target.port}`;
    return `ssh:${userPart}${target.host}${portPart}`;
  }
  return 'host';
}
export function toRegistryTarget(input: ToolTargetInput | undefined): ProcessJobTarget | undefined {
  if (input === undefined || input.kind === 'host') {
    return undefined;
  }
  if (input.kind === 'container') {
    if (typeof input.containerId !== 'string' || input.containerId.length === 0) {
      throw new Error('container target requires containerId');
    }
    return { kind: 'container', containerId: input.containerId, orgId: '', workspaceKey: '' };
  }
  if (input.kind !== 'ssh') {
    throw new Error(
      `unknown target kind "${String(input.kind)}", valid kinds: ${TOOL_TARGET_KINDS.join(' | ')}`,
    );
  }
  if (typeof input.host !== 'string' || input.host.length === 0) {
    throw new Error('ssh target requires host');
  }
  return {
    kind: 'ssh',
    host: input.host,
    ...(input.user === undefined ? {} : { user: input.user }),
    ...(input.port === undefined ? {} : { port: input.port }),
  };
}
export async function resolveRegistryTarget(
  input: ToolTargetInput | undefined,
  resolveSshTarget?: SshTargetResolver,
): Promise<ProcessJobTarget | undefined> {
  const target = toRegistryTarget(input);
  if (target === undefined || target.kind !== 'ssh' || resolveSshTarget === undefined) {
    return target;
  }
  const resolved = await resolveSshTarget(target.host.trim());
  if (resolved === undefined) {
    return target;
  }
  return {
    kind: 'ssh',
    host: resolved.host,
    ...(resolved.user === undefined ? {} : { user: resolved.user }),
    ...(resolved.port === undefined ? {} : { port: resolved.port }),
    controlPath: resolved.controlPath,
  };
}
export async function tryResolveRegistryTarget(
  input: ToolTargetInput | undefined,
  resolveSshTarget?: SshTargetResolver,
): Promise<{
  target: ProcessJobTarget | undefined;
  error?: string;
}> {
  try {
    return { target: await resolveRegistryTarget(input, resolveSshTarget) };
  } catch (err) {
    return { target: undefined, error: err instanceof Error ? err.message : String(err) };
  }
}
export function sshHostOf(input: ToolTargetInput | undefined): string | undefined {
  return input?.kind === 'ssh' && typeof input.host === 'string' ? input.host : undefined;
}
export async function sshAskGate(
  host: string | undefined,
  ports: Pick<TerminalSessionPorts, 'sshHostApproved'>,
) {
  if (host === undefined) {
    return undefined;
  }
  if (await ports.sshHostApproved?.(host)) {
    return undefined;
  }
  return { decision: 'ask' as const };
}
