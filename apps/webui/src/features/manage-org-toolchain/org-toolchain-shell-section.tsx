import type { ToolchainMode, ToolchainSettings, ToolchainShell } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/shared/ui/button';
import { RowList } from '@/shared/ui/capability-rows';
import { Input } from '@/shared/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/shared/ui/select';
import { SettingsField, SettingsSave, SettingsSection } from '@/shared/ui/settings-kit';

const MODE_LABEL: Record<ToolchainMode, string> = {
  auto: 'Auto',
  custom: 'Custom',
};

interface OrgToolchainShellSectionProps {
  mode: ToolchainMode;
  shell: string;
  shells: readonly ToolchainShell[];
  extraPathDirs: readonly string[];
  dirty: boolean;
  pending: boolean;
  onPatch: (patch: Partial<ToolchainSettings>) => void;
  onSave: () => void;
  onDiscard: () => void;
}

export function OrgToolchainShellSection({
  mode,
  shell,
  shells,
  extraPathDirs,
  dirty,
  pending,
  onPatch,
  onSave,
  onDiscard,
}: OrgToolchainShellSectionProps) {
  const [extraDir, setExtraDir] = useState('');

  return (
    <SettingsSection
      label="Shell & PATH"
      description="How binaries are resolved for terminals, language servers, and external eval runners on this host."
    >
      <SettingsField
        label="Mode"
        description={
          mode === 'custom'
            ? 'Only discovered global bin directories and the extras below are on PATH — no login-shell probe.'
            : 'Probe the login shell for PATH, then add discovered global bin directories.'
        }
        htmlFor="toolchain-mode"
      >
        <Select
          value={mode}
          onValueChange={(value) => onPatch({ mode: (value ?? 'auto') as ToolchainMode })}
        >
          <SelectTrigger
            id="toolchain-mode"
            className="w-full"
            size="sm"
            data-testid="toolchain-mode"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="auto">{MODE_LABEL.auto}</SelectItem>
              <SelectItem value="custom">{MODE_LABEL.custom}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingsField>

      <SettingsField
        label="Shell"
        description="Shell used for agent shell commands and interactive terminals; in auto mode its login PATH is probed for PATH resolution."
        htmlFor="toolchain-shell"
      >
        <Select value={shell} onValueChange={(value) => onPatch({ shell: value ?? 'auto' })}>
          <SelectTrigger
            id="toolchain-shell"
            className="w-full"
            size="sm"
            data-testid="toolchain-shell"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="auto">Auto</SelectItem>
              {shells.map((entry) => (
                <SelectItem key={entry.path} value={entry.path}>
                  {entry.kind} — {entry.path}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </SettingsField>

      <div className="flex flex-col gap-1.5 border-border/40 border-b py-2">
        <p className="font-medium text-sm leading-5">Extra PATH directories</p>
        <p className="text-muted-foreground text-xs leading-4">
          Added after the resolved PATH, tilde expansion allowed.
        </p>
        <RowList testId="toolchain-extra-dirs">
          {extraPathDirs.length === 0 ? (
            <p className="px-1 text-muted-foreground text-xs">No extra directories.</p>
          ) : (
            extraPathDirs.map((dir) => (
              <div
                key={dir}
                className="flex items-center justify-between rounded-md border px-3 py-1.5"
                data-testid="toolchain-extra-dir"
              >
                <span className="truncate font-mono text-xs">{dir}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  aria-label={`Remove ${dir}`}
                  onClick={() =>
                    onPatch({ extraPathDirs: extraPathDirs.filter((item) => item !== dir) })
                  }
                >
                  <Trash2Icon />
                </Button>
              </div>
            ))
          )}
        </RowList>
        <div className="flex items-center gap-2">
          <Input
            aria-label="Extra PATH directory"
            placeholder="~/bin or /absolute/dir"
            className="h-7 max-w-sm font-mono text-xs"
            value={extraDir}
            onChange={(event) => setExtraDir(event.target.value)}
          />
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={extraDir.trim().length === 0}
            onClick={() => {
              onPatch({ extraPathDirs: [...extraPathDirs, extraDir.trim()] });
              setExtraDir('');
            }}
          >
            <PlusIcon />
            Add
          </Button>
        </div>
      </div>

      <SettingsSave
        dirty={dirty}
        pending={pending}
        onSave={onSave}
        onDiscard={onDiscard}
        testId="toolchain-save"
      />
    </SettingsSection>
  );
}
