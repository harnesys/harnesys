import type {
  AccountKindDescriptor,
  AccountView,
  AppKindDescriptor,
  AppView,
} from '@harnesys/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Navigate } from 'react-router';
import {
  accountsQuery,
  appsQuery,
  appsQueryKey,
  catalogQuery,
  deleteAccount,
  deleteApp,
  verifyAccount,
  verifyApp,
} from '@/shared/api/apps';
import { ApiError } from '@/shared/api/client';
import { studioPath } from '@/shared/config/routes';
import { Button, buttonVariants } from '@/shared/ui/button';
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/shared/ui/dialog';
import { SettingsEmpty, SettingsErrorBanner, SettingsSection } from '@/shared/ui/settings-kit';
import { SettingsPageHead } from '@/shared/ui/settings-page';
import { buildKindIndex } from '../model/catalog.ts';
import { ConnectDialog } from './connect/connect-dialog.tsx';
import { EditAccountDialog, EditAppDialog } from './edit-dialogs.tsx';
import { ConnectAction } from './provider-hero.tsx';
import { AccountRecordCard, AppRecordCard } from './record-cards.tsx';

interface Holder {
  holderType: string;
  holderId: string;
  label: string;
}

interface ConnectTarget {
  kind: AccountKindDescriptor;
  reconnect: AccountView | null;
}

export function AppProviderPane({ orgId, providerId }: { orgId: string; providerId: string }) {
  const queryClient = useQueryClient();
  const catalogResult = useQuery(catalogQuery(orgId));
  const appsResult = useQuery(appsQuery(orgId));
  const accountsResult = useQuery(accountsQuery(orgId));
  const [connectTarget, setConnectTarget] = useState<ConnectTarget | null>(null);
  const [editingApp, setEditingApp] = useState<{ app: AppView; kind: AppKindDescriptor } | null>(
    null,
  );
  const [editingAccount, setEditingAccount] = useState<{
    account: AccountView;
    kind: AccountKindDescriptor;
  } | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [holders, setHolders] = useState<Holder[]>([]);
  const [confirming, setConfirming] = useState<{ kind: 'app' | 'account'; id: string } | null>(
    null,
  );

  const invalidate = () => queryClient.invalidateQueries({ queryKey: appsQueryKey(orgId) });
  const onError = (error: Error) => {
    setActionError(error.message);
    if (error instanceof ApiError) {
      const body = error.body as
        | { holders?: Holder[]; details?: { holders?: Holder[] } }
        | undefined;
      setHolders(body?.details?.holders ?? body?.holders ?? []);
    }
  };
  const verifyAppMutation = useMutation({
    mutationFn: (appId: string) => verifyApp(orgId, appId),
    onSuccess: invalidate,
    onError,
  });
  const verifyAccountMutation = useMutation({
    mutationFn: (accountId: string) => verifyAccount(orgId, accountId),
    onSuccess: invalidate,
    onError,
  });
  const removeApp = useMutation({
    mutationFn: (appId: string) => deleteApp(orgId, appId),
    onSuccess: invalidate,
    onError,
  });
  const removeAccount = useMutation({
    mutationFn: (accountId: string) => deleteAccount(orgId, accountId),
    onSuccess: invalidate,
    onError,
  });

  const backPath = studioPath.settings(orgId, 'apps');
  const catalog = catalogResult.data;
  const loadError = catalogResult.error ?? appsResult.error ?? accountsResult.error;
  const busy =
    verifyAppMutation.isPending ||
    verifyAccountMutation.isPending ||
    removeApp.isPending ||
    removeAccount.isPending;
  const provider = catalog?.providers.find((item) => item.id === providerId);

  if (catalogResult.isPending || !catalog) {
    return <p className="text-muted-foreground text-sm">Loading provider...</p>;
  }
  if (loadError) {
    return <SettingsErrorBanner message={loadError.message} testId="manage-apps-error" />;
  }
  if (!provider) {
    return <Navigate to={backPath} replace />;
  }

  const index = buildKindIndex(catalog);
  const apps = (appsResult.data?.apps ?? []).filter(
    (app) => index.appKinds.get(app.kind)?.provider === provider.id,
  );
  const accounts = (accountsResult.data?.accounts ?? []).filter(
    (account) => index.accountKinds.get(account.kind)?.provider === provider.id,
  );
  const appKindById = new Map(provider.appKinds.map((kind) => [kind.kind, kind]));
  const accountKindById = new Map(provider.accountKinds.map((kind) => [kind.kind, kind]));

  return (
    <div className="flex w-full flex-col gap-6" data-testid="app-provider-page">
      <div className="flex flex-col gap-6">
        <SettingsPageHead
          title={provider.label}
          description={provider.description}
          actions={
            provider.docsUrl ? (
              <a
                className={buttonVariants({ variant: 'outline' })}
                href={provider.docsUrl}
                target="_blank"
                rel="noreferrer"
              >
                Docs
              </a>
            ) : undefined
          }
        />
        {actionError ? (
          <div className="flex flex-col gap-2">
            <SettingsErrorBanner message={actionError} testId="manage-apps-action-error" />
            {holders.length > 0 ? (
              <div className="rounded-md border border-border/40 px-3 py-2">
                <p className="font-medium text-xs">Still in use by</p>
                <ul className="list-disc pl-4 text-muted-foreground text-xs">
                  {holders.map((holder) => (
                    <li key={`${holder.holderType}-${holder.holderId}`}>
                      {holder.label || `${holder.holderType} ${holder.holderId}`}
                    </li>
                  ))}
                </ul>
                <p className="text-muted-foreground text-xs">
                  Disconnect those first, then delete.
                </p>
              </div>
            ) : null}
          </div>
        ) : null}
        <SettingsSection label="Applications" count={apps.length} testId="apps-applications">
          {apps.length === 0 ? (
            <SettingsEmpty
              title="No applications"
              description="An account that needs an application creates or picks one while connecting."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {apps.map((app) => (
                <AppRecordCard
                  key={app.id}
                  app={app}
                  kind={appKindById.get(app.kind)}
                  busy={busy}
                  onVerify={() => {
                    setActionError(null);
                    verifyAppMutation.mutate(app.id);
                  }}
                  onEdit={() => {
                    const kind = appKindById.get(app.kind);
                    if (kind) {
                      setEditingApp({ app, kind });
                    }
                  }}
                  onDelete={() => setConfirming({ kind: 'app', id: app.id })}
                />
              ))}
            </div>
          )}
        </SettingsSection>
        <SettingsSection
          label="Accounts"
          count={accounts.length}
          testId="apps-accounts"
          actions={
            <ConnectAction
              kinds={provider.accountKinds}
              busy={busy}
              onPick={(kind) => setConnectTarget({ kind, reconnect: null })}
            />
          }
        >
          {accounts.length === 0 ? (
            <SettingsEmpty
              title="No accounts"
              description="Connect an account to let add-ons act on this provider."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {accounts.map((account) => (
                <AccountRecordCard
                  key={account.id}
                  account={account}
                  kind={accountKindById.get(account.kind)}
                  busy={busy}
                  onVerify={() => {
                    setActionError(null);
                    verifyAccountMutation.mutate(account.id);
                  }}
                  onReconnect={() => {
                    const kind = accountKindById.get(account.kind);
                    if (kind) {
                      setConnectTarget({ kind, reconnect: account });
                    }
                  }}
                  onEdit={() => {
                    const kind = accountKindById.get(account.kind);
                    if (kind) {
                      setEditingAccount({ account, kind });
                    }
                  }}
                  onDelete={() => setConfirming({ kind: 'account', id: account.id })}
                />
              ))}
            </div>
          )}
        </SettingsSection>
      </div>
      {connectTarget ? (
        <ConnectDialog
          orgId={orgId}
          catalog={catalog}
          kind={connectTarget.kind}
          reconnect={connectTarget.reconnect}
          onClose={() => setConnectTarget(null)}
        />
      ) : null}
      {editingApp ? (
        <EditAppDialog
          orgId={orgId}
          app={editingApp.app}
          kind={editingApp.kind}
          onClose={() => setEditingApp(null)}
        />
      ) : null}
      {editingAccount ? (
        <EditAccountDialog
          orgId={orgId}
          account={editingAccount.account}
          kind={editingAccount.kind}
          onClose={() => setEditingAccount(null)}
        />
      ) : null}
      {confirming ? (
        <ConfirmDeleteDialog
          kind={confirming.kind}
          busy={busy}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            setActionError(null);
            setHolders([]);
            if (confirming.kind === 'app') {
              removeApp.mutate(confirming.id);
            } else {
              removeAccount.mutate(confirming.id);
            }
            setConfirming(null);
          }}
        />
      ) : null}
    </div>
  );
}

function ConfirmDeleteDialog({
  kind,
  busy,
  onCancel,
  onConfirm,
}: {
  kind: 'app' | 'account';
  busy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => (open ? undefined : onCancel())}>
      <DialogContent layoutKey="app-delete-confirm">
        <DialogHeader>
          <DialogTitle>
            {kind === 'app' ? 'Delete application?' : 'Disconnect account?'}
          </DialogTitle>
        </DialogHeader>
        <DialogBody>
          <p className="text-muted-foreground text-sm">
            This removes the saved record. Provider-side access is revoked when the provider
            supports it.
          </p>
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="outline" size="sm" onClick={onCancel}>
            Cancel
          </Button>
          <Button type="button" variant="destructive" size="sm" disabled={busy} onClick={onConfirm}>
            <Trash2Icon />
            Delete
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
