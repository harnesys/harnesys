import type { ToolchainInstaller, ToolchainLanguage } from '@harnesys/contracts';
import { PlusIcon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { INSTALLER_LABEL, RUNTIME_LANGUAGE_COPY } from './runtime-labels';

interface RuntimeInstallFormProps {
  language: ToolchainLanguage;
  installer: ToolchainInstaller | null;
  value: string;
  pending: boolean;
  placeholder: string;
  onValueChange: (value: string) => void;
  onInstall: () => void;
}

export function RuntimeInstallForm({
  language,
  installer,
  value,
  pending,
  placeholder,
  onValueChange,
  onInstall,
}: RuntimeInstallFormProps) {
  const copy = RUNTIME_LANGUAGE_COPY[language];

  if (installer === null) {
    return (
      <div className="rounded-md border border-status-warn/40 bg-status-warn/10 px-3 py-2.5">
        <p className="font-medium text-sm text-status-warn">
          {copy.installerMissing?.title ?? 'No installer available'}
        </p>
        <p className="mt-1 text-muted-foreground text-xs leading-relaxed">
          {copy.installerMissing?.help ?? 'Install the runtime manager, then press Refresh.'}
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        aria-label="Version to install"
        placeholder={placeholder}
        className="h-7 w-40 font-mono text-xs"
        value={value}
        onChange={(event) => onValueChange(event.target.value)}
        data-testid="toolchain-runtime-install-input"
      />
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={value.trim().length === 0 || pending}
        onClick={onInstall}
        data-testid="toolchain-runtime-install"
      >
        <PlusIcon />
        {pending ? 'Installing...' : 'Install'}
      </Button>
      <span className="text-muted-foreground text-xs">via {INSTALLER_LABEL[installer]}</span>
    </div>
  );
}
