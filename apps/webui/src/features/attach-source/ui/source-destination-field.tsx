import { useQuery } from '@tanstack/react-query';
import { FolderSearchIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sourceDestinationDefaultQuery } from '@/shared/api/sources';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { FolderBrowser } from '@/widgets/folder-browser';
import { describeDestinationError } from '../model/destination-errors';
import type { HostOption } from '../model/source-targets';

export interface SourceDestinationFieldProps {
  orgId: string;
  idPrefix: string;
  hostOptions: HostOption[];
  hostValue: string;
  onHostChange: (value: string) => void;
  hostLocked?: boolean;
  hostHint?: string;
  hostId?: string;
  connectionId?: string;
  defaultHostId?: string;
  defaultName: string;
  destination: string;
  onDestinationChange: (path: string) => void;
  required: boolean;
  label: string;
  invalid?: boolean;
  error?: string | null;
  suggestDefault?: boolean;
  description?: string;
}

export function SourceDestinationField({
  orgId,
  idPrefix,
  hostOptions,
  hostValue,
  onHostChange,
  hostLocked = false,
  hostHint,
  hostId,
  connectionId,
  defaultHostId,
  defaultName,
  destination,
  onDestinationChange,
  required,
  label,
  invalid = false,
  error,
  suggestDefault = true,
  description,
}: SourceDestinationFieldProps) {
  const [touched, setTouched] = useState(false);
  const [browsing, setBrowsing] = useState(false);
  const defaultQuery = useQuery({
    ...sourceDestinationDefaultQuery(orgId, defaultHostId ?? '', defaultName),
    enabled: Boolean(
      suggestDefault && orgId && defaultHostId && !connectionId && defaultName.trim(),
    ),
  });
  const defaultPath = defaultQuery.data?.path;
  const appliedDefault = useRef<string | null>(null);
  useEffect(() => {
    appliedDefault.current = null;
    setTouched(false);
  }, []);
  useEffect(() => {
    if (connectionId || touched || !defaultPath) {
      return;
    }
    if (appliedDefault.current === defaultPath) {
      return;
    }
    appliedDefault.current = defaultPath;
    onDestinationChange(defaultPath);
  }, [defaultPath, touched, connectionId, onDestinationChange]);
  const hostOption = hostOptions.find((option) => option.value === hostValue);
  const defaultError = defaultQuery.isError ? describeDestinationError(defaultQuery.error) : null;
  const pathError = error ?? defaultError;
  return (
    <div className="flex flex-col gap-3">
      <Field>
        <FieldLabel htmlFor={`${idPrefix}-host`}>Host</FieldLabel>
        <Select
          items={hostOptions}
          value={hostValue}
          onValueChange={(next) => {
            if (typeof next !== 'string' || hostLocked) {
              return;
            }
            setTouched(false);
            onHostChange(next);
          }}
        >
          <SelectTrigger id={`${idPrefix}-host`} size="sm" className="w-full" disabled={hostLocked}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="w-full" align="start">
            {hostOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <FieldDescription>
          {hostHint ??
            (connectionId
              ? `Browse ${hostOption?.label ?? 'the SSH host'} over SFTP.`
              : 'Host that owns the files for this source.')}
        </FieldDescription>
      </Field>
      <Field data-invalid={(invalid && touched) || undefined}>
        <FieldLabel htmlFor={`${idPrefix}-destination`}>{label}</FieldLabel>
        <div className="flex min-w-0 items-center gap-1.5">
          <Input
            id={`${idPrefix}-destination`}
            className="min-w-0 flex-1"
            value={destination}
            placeholder="/absolute/path/on/the/host"
            aria-invalid={(invalid && touched) || undefined}
            onChange={(event) => {
              setTouched(true);
              onDestinationChange(event.target.value);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter') {
                event.preventDefault();
                setTouched(true);
                onDestinationChange(destination.trim());
              }
            }}
          />
          <Button
            type="button"
            size="icon-sm"
            variant="outline"
            title="Browse folders on the host"
            aria-label="Browse folders on the host"
            onClick={() => {
              setBrowsing((current) => !current);
            }}
          >
            <FolderSearchIcon className="size-3.5" />
          </Button>
        </div>
        <FieldDescription>
          {description ??
            (required
              ? 'The folder itself becomes the source. It must already exist on the host.'
              : 'Optional. Defaults to the managed sources folder on the selected host.')}
        </FieldDescription>
        <FieldDescription>
          Destination: <span className="font-mono">{destination.trim() || 'not selected'}</span>
        </FieldDescription>
        {defaultPath && !touched ? (
          <FieldDescription>
            Suggested: <span className="font-mono">{defaultPath}</span>
          </FieldDescription>
        ) : null}
        {pathError ? <FieldError>{pathError}</FieldError> : null}
      </Field>
      {browsing ? (
        <FolderBrowser
          key={`${hostId ?? ''}:${connectionId ?? ''}`}
          orgId={orgId}
          hostId={hostId || undefined}
          connectionId={connectionId || undefined}
          initialPath={destination.trim() || undefined}
          invalid={(invalid && touched) || undefined}
          onChange={(path) => {
            setTouched(true);
            onDestinationChange(path);
          }}
        />
      ) : null}
    </div>
  );
}
