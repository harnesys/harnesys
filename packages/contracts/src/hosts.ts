import { z } from 'zod';
import { NodeConfigSyncSchema, NodeStatusSchema } from './fleet.ts';

export const VaultRefSchema = z.string().regex(/^secret:[A-Za-z][A-Za-z0-9_-]{0,63}$/);
export type VaultRef = z.infer<typeof VaultRefSchema>;

export const SshAuthSchema = z.discriminatedUnion('method', [
  z.object({ method: z.literal('agent') }),
  z.object({ method: z.literal('password'), passwordRef: VaultRefSchema }),
  z.object({
    method: z.literal('key'),
    keyRef: VaultRefSchema,
    passphraseRef: VaultRefSchema.optional(),
  }),
  z.object({
    method: z.literal('key-file'),
    path: z.string().min(1),
    passphraseRef: VaultRefSchema.optional(),
  }),
]);
export type SshAuth = z.infer<typeof SshAuthSchema>;

export const SshAuthMethodSchema = z.enum(['agent', 'password', 'key', 'key-file']);
export type SshAuthMethod = z.infer<typeof SshAuthMethodSchema>;

const SshHostSchema = z
  .string()
  .min(1)
  .max(255)
  .regex(/^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?$/, 'host must be a hostname or IP address');

const SshUserSchema = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z_][A-Za-z0-9._-]*$/, 'username must not start with "-"');

const ProxyJumpSchema = z
  .string()
  .min(1)
  .refine(
    (value) =>
      value
        .split(',')
        .every((part) =>
          /^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?(@[A-Za-z_][A-Za-z0-9._-]*)?(:[0-9]{1,5})?$/.test(
            part.trim(),
          ),
        ),
    'proxyJump must be a comma separated list of user@host:port entries',
  );

export const SshTransportSchema = z.object({
  kind: z.literal('ssh'),
  host: SshHostSchema,
  port: z.number().int().min(1).max(65535).default(22),
  username: SshUserSchema,
  auth: SshAuthSchema,
  proxyJump: ProxyJumpSchema.optional(),
  keepAliveSec: z.number().int().min(0).max(3600).default(15),
});
export type SshTransport = z.infer<typeof SshTransportSchema>;

export const HostTransportSchema = z.discriminatedUnion('kind', [SshTransportSchema]);
export type HostTransport = z.infer<typeof HostTransportSchema>;

export const HostKeyEntrySchema = z.object({
  algorithm: z.string().min(1),
  fingerprint: z.string().regex(/^SHA256:[A-Za-z0-9+/]+$/),
  publicKey: z.string().min(1),
});
export type HostKeyEntry = z.infer<typeof HostKeyEntrySchema>;

export const HostFactsSchema = z.object({
  os: z.string().min(1),
  arch: z.string().min(1),
  distro: z.string().min(1).optional(),
  home: z.string().min(1),
  shell: z.string().min(1),
  kernel: z.string().min(1).optional(),
  collectedAt: z.string().min(1),
});
export type HostFacts = z.infer<typeof HostFactsSchema>;

export const HostFleetConnectivitySchema = z.enum(['direct', 'tunnel']);
export type HostFleetConnectivity = z.infer<typeof HostFleetConnectivitySchema>;

export const HostServiceManagerSchema = z.enum([
  'systemd-system',
  'systemd-user',
  'launchd',
  'manual',
]);
export type HostServiceManager = z.infer<typeof HostServiceManagerSchema>;

export const HostDownloadModeSchema = z.enum(['remote', 'upload']);
export type HostDownloadMode = z.infer<typeof HostDownloadModeSchema>;

export const HostFleetConfigSchema = z.object({
  connectivity: HostFleetConnectivitySchema,
  tunnelPort: z.number().int().min(1).max(65535).optional(),
  serviceManager: HostServiceManagerSchema,
  installPrefix: z.string().min(1),
  installedVersion: z.string().min(1),
  downloadMode: HostDownloadModeSchema,
});
export type HostFleetConfig = z.infer<typeof HostFleetConfigSchema>;

export const SshErrorCodeSchema = z.enum([
  'AUTH_FAILED',
  'HOST_KEY_UNTRUSTED',
  'HOST_KEY_CHANGED',
  'UNREACHABLE',
  'TIMEOUT',
  'KEY_INVALID',
  'PASSPHRASE_WRONG',
  'SECRET_MISSING',
  'SFTP_UNAVAILABLE',
  'SSH_BINARY_MISSING',
  'TUNNEL_PORT_BUSY',
  'UNKNOWN',
]);
export type SshErrorCode = z.infer<typeof SshErrorCodeSchema>;

export const HostConnectionStateSchema = z.enum(['idle', 'connecting', 'connected', 'error']);
export type HostConnectionState = z.infer<typeof HostConnectionStateSchema>;

export const HostConnectionStatusSchema = z.object({
  state: HostConnectionStateSchema,
  code: SshErrorCodeSchema.optional(),
  message: z.string().optional(),
  checkedAt: z.string().optional(),
});
export type HostConnectionStatus = z.infer<typeof HostConnectionStatusSchema>;

export const HostConnectionSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1),
  description: z.string(),
  transport: HostTransportSchema,
  hostKeys: z.array(HostKeyEntrySchema),
  nodeId: z.string().uuid().nullable(),
  fleet: HostFleetConfigSchema.nullable(),
  facts: HostFactsSchema.nullable(),
  status: HostConnectionStatusSchema,
  createdAt: z.string().min(1),
  updatedAt: z.string().min(1),
});
export type HostConnection = z.infer<typeof HostConnectionSchema>;

export const HostKindSchema = z.enum(['local', 'ssh', 'fleet-node']);
export type HostKind = z.infer<typeof HostKindSchema>;

export const HostConnectionSummarySchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535),
  username: z.string().min(1),
  authMethod: SshAuthMethodSchema,
});
export type HostConnectionSummary = z.infer<typeof HostConnectionSummarySchema>;

export const HostViewConnectionSchema = z.object({
  id: z.string().uuid(),
  summary: HostConnectionSummarySchema,
  status: HostConnectionStatusSchema,
  facts: HostFactsSchema.nullable(),
});
export type HostViewConnection = z.infer<typeof HostViewConnectionSchema>;

export const HostViewNodeSchema = z.object({
  id: z.string().uuid(),
  role: z.enum(['relay', 'worker']),
  status: NodeStatusSchema,
  sync: NodeConfigSyncSchema.nullable(),
  activeRuns: z.number().int().nonnegative(),
  diskFreeBytes: z.number().nullable(),
  dockerAvailable: z.boolean().nullable(),
  lastSeenAt: z.string().nullable(),
});
export type HostViewNode = z.infer<typeof HostViewNodeSchema>;

export const HostFleetStateSchema = z.enum(['none', 'provisioning', 'linked', 'incompatible']);
export type HostFleetState = z.infer<typeof HostFleetStateSchema>;

export const HostTunnelStateSchema = z.enum(['off', 'connecting', 'up', 'error']);
export type HostTunnelState = z.infer<typeof HostTunnelStateSchema>;

export const HostViewTunnelSchema = z.object({
  state: HostTunnelStateSchema,
  remotePort: z.number().int().min(1).max(65535),
});
export type HostViewTunnel = z.infer<typeof HostViewTunnelSchema>;

export const HostCapabilitiesSchema = z.object({
  terminal: z.boolean(),
  files: z.boolean(),
  agentRuns: z.boolean(),
});
export type HostCapabilities = z.infer<typeof HostCapabilitiesSchema>;

export const HostViewSchema = z.object({
  id: z.string().uuid(),
  kind: HostKindSchema,
  name: z.string().min(1),
  description: z.string(),
  connection: HostViewConnectionSchema.optional(),
  node: HostViewNodeSchema.optional(),
  fleet: HostFleetStateSchema,
  tunnel: HostViewTunnelSchema.optional(),
  capabilities: HostCapabilitiesSchema,
  sourceCount: z.number().int().nonnegative(),
  jobId: z.string().uuid().optional(),
});
export type HostView = z.infer<typeof HostViewSchema>;

export const DoctorCheckStatusSchema = z.enum(['ok', 'warn', 'fail', 'info']);
export type DoctorCheckStatus = z.infer<typeof DoctorCheckStatusSchema>;

export const DoctorFixSchema = z.enum([
  'install-deps',
  'retry',
  'open-vault',
  'edit-credentials',
  'trust-key',
  'make-fleet-node',
  'open-docs',
]);
export type DoctorFix = z.infer<typeof DoctorFixSchema>;

export const DoctorCheckSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  status: DoctorCheckStatusSchema,
  detail: z.string(),
  fix: DoctorFixSchema.optional(),
});
export type DoctorCheck = z.infer<typeof DoctorCheckSchema>;

export const HostDoctorReportSchema = z.object({
  collectedAt: z.string().min(1),
  checks: z.array(DoctorCheckSchema),
  facts: HostFactsSchema,
});
export type HostDoctorReport = z.infer<typeof HostDoctorReportSchema>;

export const HostJobKindSchema = z.enum(['provision', 'update', 'uninstall']);
export type HostJobKind = z.infer<typeof HostJobKindSchema>;

export const HostJobStateSchema = z.enum(['running', 'succeeded', 'failed']);
export type HostJobState = z.infer<typeof HostJobStateSchema>;

export const HostJobStepStateSchema = z.enum(['pending', 'running', 'done', 'failed', 'skipped']);
export type HostJobStepState = z.infer<typeof HostJobStepStateSchema>;

export const HostJobStepSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  state: HostJobStepStateSchema,
  detail: z.string().optional(),
});
export type HostJobStep = z.infer<typeof HostJobStepSchema>;

export const HostJobSchema = z.object({
  id: z.string().uuid(),
  hostId: z.string().uuid(),
  kind: HostJobKindSchema,
  state: HostJobStateSchema,
  steps: z.array(HostJobStepSchema),
  logTail: z.string(),
  seq: z
    .number()
    .int()
    .nonnegative()
    .describe('monotonically increasing log batch counter starting at 1'),
  error: z.string().optional(),
  startedAt: z.string().min(1),
  finishedAt: z.string().optional(),
});
export type HostJob = z.infer<typeof HostJobSchema>;

export const HostTestResultSchema = z.object({
  status: HostConnectionStatusSchema,
  facts: HostFactsSchema.nullable(),
});
export type HostTestResult = z.infer<typeof HostTestResultSchema>;

export const ImportedSshHostSchema = z.object({
  alias: z.string().min(1),
  hostName: z.string().min(1),
  port: z.number().int().min(1).max(65535).optional(),
  username: z.string().min(1).optional(),
  identityFile: z.string().min(1).optional(),
  proxyJump: z.string().min(1).optional(),
});
export type ImportedSshHost = z.infer<typeof ImportedSshHostSchema>;

export const CreateHostBodySchema = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().max(500).optional(),
  transport: HostTransportSchema,
  hostKeys: z.array(HostKeyEntrySchema).min(1),
});
export type CreateHostBody = z.infer<typeof CreateHostBodySchema>;

export const UpdateHostBodySchema = z.object({
  name: z.string().trim().min(1).max(80).optional(),
  description: z.string().max(500).optional(),
  transport: HostTransportSchema.optional(),
  hostKeys: z.array(HostKeyEntrySchema).min(1).optional(),
});
export type UpdateHostBody = z.infer<typeof UpdateHostBodySchema>;

export const ScanHostKeyBodySchema = z.object({
  host: z.string().min(1),
  port: z.number().int().min(1).max(65535).optional(),
});
export type ScanHostKeyBody = z.infer<typeof ScanHostKeyBodySchema>;

export const TestHostBodySchema = z.object({
  transport: HostTransportSchema,
  hostKeys: z.array(HostKeyEntrySchema).min(1),
});
export type TestHostBody = z.infer<typeof TestHostBodySchema>;

export const TrustHostKeyBodySchema = z.object({
  fingerprints: z.array(z.string().min(1)).min(1),
  confirmChanged: z.boolean().optional(),
});
export type TrustHostKeyBody = z.infer<typeof TrustHostKeyBodySchema>;

export const GenerateHostKeyBodySchema = z.object({
  name: z.string().trim().min(1).max(48),
  comment: z.string().trim().max(120).optional(),
});
export type GenerateHostKeyBody = z.infer<typeof GenerateHostKeyBodySchema>;

export const GenerateHostKeyResultSchema = z.object({
  secretRef: VaultRefSchema,
  publicKey: z.string().min(1),
});
export type GenerateHostKeyResult = z.infer<typeof GenerateHostKeyResultSchema>;

export const DeleteHostQuerySchema = z.object({
  mode: z.enum(['connection', 'full']).optional(),
});
export type DeleteHostQuery = z.infer<typeof DeleteHostQuerySchema>;

export const SourceCapabilitiesSchema = z.object({
  files: z.boolean(),
  watch: z.boolean(),
  git: z.boolean(),
  lsp: z.boolean(),
  knowledge: z.boolean(),
  agentRuns: z.boolean(),
  terminal: z.boolean(),
});
export type SourceCapabilities = z.infer<typeof SourceCapabilitiesSchema>;
