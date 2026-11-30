import { useQuery } from '@tanstack/react-query';
import { ChevronDownIcon } from 'lucide-react';
import type { UseFormReturn } from 'react-hook-form';
import { sshConfigQuery } from '@/shared/api';
import { Button } from '@/shared/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu';
import type { HostFormInput, HostFormOutput } from './host-form-fields';

interface HostImportMenuProps {
  orgId: string;
  form: UseFormReturn<HostFormInput, unknown, HostFormOutput>;
}

export function HostImportMenu({ orgId, form }: HostImportMenuProps) {
  const { data: imported = [], isPending } = useQuery(sshConfigQuery(orgId));

  return (
    <div className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          render={
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={isPending}
              data-testid="host-import"
            />
          }
        >
          Import from ~/.ssh/config
          <ChevronDownIcon className="size-3.5" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="min-w-64">
          <DropdownMenuGroup>
            <DropdownMenuLabel>{`${imported.length} host${imported.length === 1 ? '' : 's'}`}</DropdownMenuLabel>
            {imported.length === 0 ? (
              <p className="px-1.5 py-1 text-muted-foreground text-xs">
                No hosts found in ~/.ssh/config on this machine.
              </p>
            ) : (
              imported.map((entry) => (
                <DropdownMenuItem
                  key={entry.alias}
                  onClick={() => {
                    form.setValue('host', entry.hostName);
                    if (entry.port) {
                      form.setValue('port', String(entry.port));
                    }
                    if (entry.username) {
                      form.setValue('username', entry.username);
                    }
                    if (entry.identityFile) {
                      form.setValue('authMethod', 'key');
                      form.setValue('keySource', 'file');
                      form.setValue('keyFile', entry.identityFile);
                    }
                    if (entry.proxyJump) {
                      form.setValue('proxyJump', entry.proxyJump);
                    }
                    if (!form.getValues('name').trim()) {
                      form.setValue('name', entry.alias);
                    }
                  }}
                  data-testid={`host-import-${entry.alias}`}
                >
                  <span className="flex min-w-0 flex-col gap-0.5">
                    <span className="truncate text-sm">{entry.alias}</span>
                    <span className="truncate font-mono text-muted-foreground text-xs">
                      {entry.username ? `${entry.username}@` : ''}
                      {entry.hostName}
                      {entry.port ? `:${entry.port}` : ''}
                    </span>
                  </span>
                </DropdownMenuItem>
              ))
            )}
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
