import type {
  GenerateHostKeyResult,
  HostKeyEntry,
  HostView,
  SshErrorCode,
  SshTransport,
  UpdateHostBody,
} from '@harnesys/contracts';
import { zodResolver } from '@hookform/resolvers/zod';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate } from 'react-router';
import { createHost, hostsQueryKey, scanHostKeys, testHost, updateHost } from '@/shared/api';
import { studioPath } from '@/shared/config/routes';
import { type DialogComponentProps, dialog } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { DialogFooter } from '@/shared/ui/dialog';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { toast } from '@/shared/ui/toast';
import { sshErrorCodeOf } from './host-error-code';
import { HostFormBody } from './host-form-body';
import {
  type HostFormInput,
  type HostFormOutput,
  type HostFormSeed,
  hostFieldsFromView,
  hostFormFieldsSchema,
  isTransportChanged,
  seededHostFields,
  transportFromFields,
} from './host-form-fields';
import { HostTestFailure } from './host-test-failure';
import { HostTrustStep } from './host-trust-step';

export interface HostDialogData {
  orgId: string;
  host?: HostView;
  seed?: HostFormSeed;
}

export function openHostDialog(data: HostDialogData): Promise<boolean | null> {
  const editing = Boolean(data.host);
  return dialog.open<boolean, HostDialogData>(HostDialog, {
    title: editing ? `Edit ${data.host?.name ?? 'host'}` : 'Add SSH host',
    description: editing
      ? 'Update the connection. Changing the address or credentials rescans and tests the host.'
      : 'The relay connects with these credentials, then stores the trusted host key.',
    data,
    className: 'sm:max-w-2xl',
    testId: 'host-dialog',
  });
}

function HostDialog({ onResolve, data }: DialogComponentProps<boolean, HostDialogData>) {
  const orgId = data?.orgId ?? '';
  const editHost = data?.host;
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [initial] = useState<HostFormInput>(() =>
    editHost ? hostFieldsFromView(editHost) : seededHostFields(data?.seed),
  );
  const form = useForm<HostFormInput, unknown, HostFormOutput>({
    resolver: zodResolver(hostFormFieldsSchema),
    defaultValues: initial,
  });
  const [phase, setPhase] = useState<'form' | 'trust'>('form');
  const [draft, setDraft] = useState<{
    values: HostFormOutput;
    transport: SshTransport;
  } | null>(null);
  const [hostKeys, setHostKeys] = useState<HostKeyEntry[]>([]);
  const [trusted, setTrusted] = useState(false);
  const [generated, setGenerated] = useState<GenerateHostKeyResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [code, setCode] = useState<SshErrorCode | null>(null);

  const persist = async (
    values: HostFormOutput,
    transport?: SshTransport,
    keys?: HostKeyEntry[],
  ) => {
    const connectionId = editHost?.connection?.id ?? editHost?.id;
    const description = values.description.trim();
    if (editHost && connectionId) {
      const body: UpdateHostBody = { name: values.name.trim(), description };
      if (transport && keys) {
        body.transport = transport;
        body.hostKeys = keys;
        body.confirmChanged = true;
      }
      await updateHost(orgId, connectionId, body);
    } else {
      if (!transport || !keys) {
        throw new Error('Connection details are required');
      }
      await createHost(orgId, {
        name: values.name.trim(),
        ...(description ? { description } : {}),
        transport,
        hostKeys: keys,
      });
    }
    await queryClient.invalidateQueries({ queryKey: hostsQueryKey(orgId) });
    toast.add({
      title: editHost ? 'Host updated' : 'Host added',
      description: values.name.trim(),
    });
  };

  const runTest = async (values: HostFormOutput, transport: SshTransport, keys: HostKeyEntry[]) => {
    setBusy(true);
    setMessage(null);
    setCode(null);
    try {
      const result = await testHost(orgId, { transport, hostKeys: keys });
      if (result.status.state !== 'connected') {
        setMessage(result.status.message ?? 'The connection test did not succeed.');
        setCode(result.status.code ?? null);
        return;
      }
      await persist(values, transport, keys);
      onResolve?.(true);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'The connection test failed');
      setCode(sshErrorCodeOf(err) ?? 'UNKNOWN');
    } finally {
      setBusy(false);
    }
  };

  const submitDetails = form.handleSubmit(async (values) => {
    setMessage(null);
    setCode(null);
    if (editHost && !isTransportChanged(initial, values)) {
      setBusy(true);
      try {
        await persist(values);
        onResolve?.(true);
      } catch (err) {
        setMessage(err instanceof Error ? err.message : 'Could not save the host');
      } finally {
        setBusy(false);
      }
      return;
    }
    const built = transportFromFields(values);
    if (!built.ok) {
      if (built.field) {
        form.setError(built.field, { message: built.message });
      } else {
        setMessage(built.message);
      }
      return;
    }
    setBusy(true);
    try {
      const keys = await scanHostKeys(orgId, {
        host: built.transport.host,
        port: built.transport.port,
      });
      if (keys.length === 0) {
        setMessage('The host returned no SSH host key. Check the address and port.');
        return;
      }
      setDraft({ values, transport: built.transport });
      setHostKeys(keys);
      setTrusted(false);
      setPhase('trust');
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not scan the host key');
    } finally {
      setBusy(false);
    }
  });

  const confirmTrust = () => {
    if (!draft || !trusted) {
      setMessage('Trust the host key before connecting.');
      return;
    }
    void runTest(draft.values, draft.transport, hostKeys);
  };

  const rescan = async () => {
    if (!draft) {
      return;
    }
    setBusy(true);
    setMessage(null);
    setCode(null);
    try {
      const keys = await scanHostKeys(orgId, {
        host: draft.transport.host,
        port: draft.transport.port,
      });
      if (keys.length === 0) {
        setMessage('The host returned no SSH host key. Check the address and port.');
        return;
      }
      setHostKeys(keys);
      setTrusted(false);
    } catch (err) {
      setMessage(err instanceof Error ? err.message : 'Could not rescan the host key');
    } finally {
      setBusy(false);
    }
  };

  const openVault = () => {
    onResolve?.(false);
    void navigate(studioPath.settings(orgId, 'secrets'));
  };

  if (phase === 'trust') {
    return (
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
          {message ? (
            <HostTestFailure
              message={message}
              code={code}
              onEditCredentials={() => {
                setPhase('form');
              }}
              onOpenVault={openVault}
              onRetry={() => {
                if (draft) {
                  void runTest(draft.values, draft.transport, hostKeys);
                }
              }}
              onRescan={() => void rescan()}
            />
          ) : null}
          <HostTrustStep hostKeys={hostKeys} trusted={trusted} onTrustedChange={setTrusted} />
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => {
              setPhase('form');
              setMessage(null);
              setCode(null);
            }}
            data-testid="host-dialog-back"
          >
            Back
          </Button>
          <Button
            type="button"
            disabled={busy || !trusted}
            onClick={confirmTrust}
            data-testid="host-dialog-connect"
          >
            {editHost ? 'Connect and save' : 'Connect and add'}
          </Button>
        </DialogFooter>
      </div>
    );
  }

  return (
    <form
      className="flex min-h-0 flex-1 flex-col gap-4"
      onSubmit={submitDetails}
      data-testid="host-dialog-form"
    >
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto">
        {message ? <SettingsErrorBanner message={message} testId="host-dialog-error" /> : null}
        <HostFormBody orgId={orgId} form={form} generated={generated} onGenerated={setGenerated} />
      </div>
      <DialogFooter>
        <Button
          type="button"
          variant="outline"
          disabled={busy}
          onClick={() => onResolve?.(false)}
          data-testid="host-dialog-cancel"
        >
          Cancel
        </Button>
        <Button type="submit" disabled={busy} data-testid="host-dialog-submit">
          {editHost ? 'Save changes' : 'Add and connect'}
        </Button>
      </DialogFooter>
    </form>
  );
}
