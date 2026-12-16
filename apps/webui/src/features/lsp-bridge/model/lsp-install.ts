import { ensureOrgLspServer } from '@/shared/api/org-lsp';
import { toast } from '@/shared/ui/toast';
import type { LspInstallCandidate } from './lsp-gap';
import { lspInstallKey, useLspInstallStore } from './lsp-install.store';

const dismissed = new Map<string, true>();
const inFlight = new Map<string, Promise<boolean>>();

type CandidateAction = 'enable' | 'install' | 'add' | 'manual';

export function lspInstallToastId(orgId: string, serverId: string): string {
  return `lsp-install:${orgId}:${serverId}`;
}

export function offerLspInstall(orgId: string, candidate: LspInstallCandidate): void {
  const key = lspInstallKey(orgId, candidate.serverId);
  if (dismissed.has(key)) {
    return;
  }
  const action = actionOf(candidate);
  if (action === 'manual') {
    toast.add({
      id: lspInstallToastId(orgId, candidate.serverId),
      title: `${candidate.label} language server`,
      description: installDescription(candidate),
      timeout: 6000,
      actionProps: undefined,
      onClose: () => dismissed.set(key, true),
    });
    return;
  }
  toast.add({
    id: lspInstallToastId(orgId, candidate.serverId),
    title: `${candidate.label} language server`,
    description: installDescription(candidate),
    timeout: 0,
    actionProps: {
      children: actionLabel(candidate),
      onClick: () => void runLspInstall(orgId, candidate),
    },
    onClose: () => dismissed.set(key, true),
  });
}

export function runLspInstall(orgId: string, candidate: LspInstallCandidate): Promise<boolean> {
  const action = actionOf(candidate);
  if (action === 'manual') {
    offerLspInstall(orgId, candidate);
    return Promise.resolve(false);
  }
  const key = lspInstallKey(orgId, candidate.serverId);
  const existing = inFlight.get(key);
  if (existing !== undefined) {
    return existing;
  }
  const id = lspInstallToastId(orgId, candidate.serverId);
  const verb = actionVerb(action);
  toast.add({
    id,
    type: 'loading',
    title: `${verb} ${candidate.label}…`,
    description: candidate.command,
    timeout: 0,
    actionProps: undefined,
  });
  useLspInstallStore.getState().setInstalling(key, true);
  const promise = ensureOrgLspServer(orgId, candidate)
    .then(() => {
      useLspInstallStore.getState().markInstalled();
      toast.add({
        id,
        type: 'success',
        title:
          action === 'add'
            ? `${candidate.label} added`
            : `${candidate.label} language server ${action === 'enable' ? 'enabled' : 'installed'}`,
        description:
          action === 'add'
            ? `Install manually: ${candidate.install}`
            : 'Diagnostics reconnect on the next editor request.',
        timeout: 4000,
        actionProps: undefined,
      });
      return true;
    })
    .catch((error: unknown) => {
      toast.add({
        id,
        type: 'error',
        title: 'LSP install failed',
        description: errorMessage(error),
        timeout: 0,
        actionProps: {
          children: 'Retry',
          onClick: () => void runLspInstall(orgId, candidate),
        },
      });
      return false;
    })
    .finally(() => {
      inFlight.delete(key);
      useLspInstallStore.getState().setInstalling(key, false);
    });
  inFlight.set(key, promise);
  return promise;
}

function actionOf(candidate: LspInstallCandidate): CandidateAction {
  if (candidate.binaryOk) {
    return 'enable';
  }
  if (candidate.installable) {
    return 'install';
  }
  return candidate.configured ? 'manual' : 'add';
}

function actionLabel(candidate: LspInstallCandidate): string {
  const action = actionOf(candidate);
  if (action === 'enable') {
    return 'Enable';
  }
  return action === 'install' ? 'Install' : 'Add';
}

function actionVerb(action: CandidateAction): string {
  if (action === 'enable') {
    return 'Enabling';
  }
  if (action === 'install') {
    return 'Installing';
  }
  return 'Adding';
}

function installDescription(candidate: LspInstallCandidate): string {
  const action = actionOf(candidate);
  if (action === 'enable') {
    return 'Available on this host but not enabled for this project.';
  }
  if (action === 'install') {
    return `Not installed. ${candidate.install}`;
  }
  if (action === 'manual') {
    return `Configured but not installed on this host. Install manually: ${candidate.install}`;
  }
  return `Not configured. Install manually: ${candidate.install}`;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unknown error';
}
