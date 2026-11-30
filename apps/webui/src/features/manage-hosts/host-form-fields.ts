import type { HostView, SshAuth, SshTransport } from '@harnesys/contracts';
import { SshTransportSchema } from '@harnesys/contracts';
import { z } from 'zod';

const NameSchema = z
  .string()
  .trim()
  .min(1, 'Name is required')
  .max(80, 'Keep the name under 80 characters');
const HostSchema = z
  .string()
  .trim()
  .min(1, 'Host is required')
  .max(255)
  .regex(/^[A-Za-z0-9]([A-Za-z0-9._:-]*[A-Za-z0-9])?$/, 'Use a hostname or IP address');
const UsernameSchema = z
  .string()
  .trim()
  .min(1, 'Username is required')
  .max(64)
  .regex(/^[A-Za-z_][A-Za-z0-9._-]*$/, 'Username must not start with "-"');
const PortSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, 'Port must be a number')
  .transform(Number)
  .pipe(z.number().int().min(1).max(65535));
const KeepAliveSchema = z
  .string()
  .trim()
  .regex(/^\d+$/, 'Keep-alive must be a number of seconds')
  .transform(Number)
  .pipe(z.number().int().min(0).max(3600));
const ProxyJumpSchema = z
  .string()
  .trim()
  .refine(
    (value) => value.length === 0 || SshTransportSchema.shape.proxyJump.safeParse(value).success,
    'Use user@host:port entries separated by commas',
  );

export const hostFormFieldsSchema = z.object({
  name: NameSchema,
  description: z.string().trim().max(500, 'Keep the description under 500 characters'),
  host: HostSchema,
  port: PortSchema,
  username: UsernameSchema,
  authMethod: z.enum(['agent', 'password', 'key']),
  keySource: z.enum(['vault', 'file', 'generate']),
  passwordRef: z.string().trim(),
  keyRef: z.string().trim(),
  keyFile: z.string().trim(),
  passphraseRef: z.string().trim(),
  proxyJump: ProxyJumpSchema,
  keepAliveSec: KeepAliveSchema,
});

export type HostFormInput = z.input<typeof hostFormFieldsSchema>;
export type HostFormOutput = z.output<typeof hostFormFieldsSchema>;
export type HostFormAuthMethod = 'agent' | 'password' | 'key';
export type HostAuthField = 'passwordRef' | 'keyRef' | 'keyFile';

export interface HostFormSeed {
  name?: string;
  host?: string;
  port?: number;
  username?: string;
}

export function emptyHostFields(): HostFormInput {
  return {
    name: '',
    description: '',
    host: '',
    port: '22',
    username: '',
    authMethod: 'agent',
    keySource: 'vault',
    passwordRef: '',
    keyRef: '',
    keyFile: '',
    passphraseRef: '',
    proxyJump: '',
    keepAliveSec: '15',
  };
}

export function seededHostFields(seed: HostFormSeed = {}): HostFormInput {
  const base = emptyHostFields();
  return {
    ...base,
    name: seed.name?.trim() ?? base.name,
    host: seed.host?.trim() ?? base.host,
    port: seed.port === undefined ? base.port : String(seed.port),
    username: seed.username?.trim() ?? base.username,
  };
}

export function hostFieldsFromView(host: HostView): HostFormInput {
  const connection = host.connection;
  if (!connection) {
    return emptyHostFields();
  }
  const transport = connection.transport;
  const auth = transport.auth;
  const authMethod = authMethodFromTransport(auth);
  return {
    name: host.name,
    description: host.description,
    host: transport.host,
    port: String(transport.port),
    username: transport.username,
    authMethod,
    keySource: auth.method === 'key-file' ? 'file' : 'vault',
    passwordRef: auth.method === 'password' ? auth.passwordRef : '',
    keyRef: auth.method === 'key' ? auth.keyRef : '',
    keyFile: auth.method === 'key-file' ? auth.path : '',
    passphraseRef:
      auth.method === 'key' || auth.method === 'key-file' ? (auth.passphraseRef ?? '') : '',
    proxyJump: transport.proxyJump ?? '',
    keepAliveSec: String(transport.keepAliveSec),
  };
}

function authMethodFromTransport(auth: SshAuth): HostFormAuthMethod {
  if (auth.method === 'agent') {
    return 'agent';
  }
  if (auth.method === 'password') {
    return 'password';
  }
  return 'key';
}

export type TransportBuild =
  | { ok: true; transport: SshTransport }
  | { ok: false; field?: HostAuthField; message: string };

export function transportFromFields(values: HostFormOutput): TransportBuild {
  const auth = authFromFields(values);
  if (!auth.ok) {
    return auth;
  }
  const parsed = SshTransportSchema.safeParse({
    kind: 'ssh',
    host: values.host.trim(),
    port: values.port,
    username: values.username.trim(),
    auth: auth.auth,
    keepAliveSec: values.keepAliveSec,
    ...(values.proxyJump.length > 0 ? { proxyJump: values.proxyJump.trim() } : {}),
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return { ok: false, message: issue?.message ?? 'Check the connection fields' };
  }
  return { ok: true, transport: parsed.data };
}

function authFromFields(
  values: HostFormOutput,
): { ok: true; auth: SshAuth } | { ok: false; field?: HostAuthField; message: string } {
  if (values.authMethod === 'agent') {
    return { ok: true, auth: { method: 'agent' } };
  }
  if (values.authMethod === 'password') {
    if (!values.passwordRef) {
      return { ok: false, field: 'passwordRef', message: 'Choose a Vault password secret' };
    }
    return { ok: true, auth: { method: 'password', passwordRef: values.passwordRef } };
  }
  const passphraseRef = values.passphraseRef ? values.passphraseRef : undefined;
  if (values.keySource === 'file') {
    if (!values.keyFile.trim()) {
      return {
        ok: false,
        field: 'keyFile',
        message: 'Enter the path to the private key on this machine',
      };
    }
    return {
      ok: true,
      auth: {
        method: 'key-file',
        path: values.keyFile.trim(),
        ...(passphraseRef ? { passphraseRef } : {}),
      },
    };
  }
  if (!values.keyRef) {
    return {
      ok: false,
      field: 'keyRef',
      message:
        values.keySource === 'generate'
          ? 'Generate a key before saving'
          : 'Choose a Vault private key secret',
    };
  }
  return {
    ok: true,
    auth: {
      method: 'key',
      keyRef: values.keyRef,
      ...(passphraseRef ? { passphraseRef } : {}),
    },
  };
}

export function isTransportChanged(initial: HostFormInput, values: HostFormOutput): boolean {
  if (values.host.trim() !== initial.host) {
    return true;
  }
  if (String(values.port) !== initial.port || values.username.trim() !== initial.username) {
    return true;
  }
  if (values.authMethod !== initial.authMethod) {
    return true;
  }
  if (values.authMethod === 'key' && values.keySource !== initial.keySource) {
    return true;
  }
  if (values.passwordRef !== initial.passwordRef) {
    return true;
  }
  if (values.keyRef !== initial.keyRef || values.keyFile !== initial.keyFile) {
    return true;
  }
  if (values.passphraseRef !== initial.passphraseRef) {
    return true;
  }
  if (values.proxyJump !== initial.proxyJump) {
    return true;
  }
  return String(values.keepAliveSec) !== initial.keepAliveSec;
}
