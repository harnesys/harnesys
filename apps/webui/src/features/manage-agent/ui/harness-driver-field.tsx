import type { HarnessDriverInfo } from '@harnesys/contracts';
import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react';
import { ErrorNotice, ErrorNoticeAction } from '@/shared/ui/error-notice';
import { Field, FieldLabel } from '@/shared/ui/field';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { harnessUnavailableLabel } from '../model/harness-engine';

function driverOptionLabel(driver: HarnessDriverInfo): string {
  if (driver.available) {
    return driver.label;
  }
  return `${driver.label} — ${harnessUnavailableLabel(driver.unavailableReason)}`;
}

function driverUnavailableText(driver: HarnessDriverInfo): string {
  const label = harnessUnavailableLabel(driver.unavailableReason);
  const versions = [
    driver.installedVersion ? `installed v${driver.installedVersion}` : null,
    driver.minimumVersion ? `requires v${driver.minimumVersion} or newer` : null,
  ]
    .filter((part): part is string => Boolean(part))
    .join(', ');
  const detail = versions ? `${label} (${versions})` : label;
  if (driver.unavailableReason === 'binary_missing') {
    return `${detail}. Install the CLI, then retry.`;
  }
  if (driver.unavailableReason === 'auth_missing') {
    return `${detail}. Sign in with the CLI, then retry.`;
  }
  if (driver.unavailableReason === 'version_unsupported') {
    return `${detail}. Upgrade the CLI, then retry.`;
  }
  return `${detail}. The driver check failed.`;
}

function DriverStatus({ driver }: { driver: HarnessDriverInfo }) {
  if (driver.available) {
    const detail = driver.installedVersion ? `Installed v${driver.installedVersion}` : 'Available';
    const minimum = driver.minimumVersion ? ` · minimum v${driver.minimumVersion}` : '';
    return (
      <p className="text-muted-foreground text-xs">
        {detail}
        {minimum}
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1.5 rounded-md bg-status-warn/10 px-2 py-1.5 text-status-warn text-xs leading-snug">
      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      <span>{driverUnavailableText(driver)}</span>
    </p>
  );
}

function DriverSelect({
  value,
  drivers,
  onChange,
}: {
  value: string;
  drivers: HarnessDriverInfo[];
  onChange: (value: string) => void;
}) {
  const currentUnmatched = value !== '' && !drivers.some((driver) => driver.id === value);
  const items = [
    ...drivers.map((driver) => ({ value: driver.id, label: driverOptionLabel(driver) })),
    ...(currentUnmatched ? [{ value, label: `${value} (current)` }] : []),
  ];
  return (
    <Select
      items={items}
      value={value}
      onValueChange={(next) => {
        if (next !== null) {
          onChange(next);
        }
      }}
    >
      <SelectTrigger id="agent-engine-driver" data-testid="agent-engine-driver">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {items.map((item) => (
          <SelectItem key={item.value} value={item.value}>
            {item.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

export interface HarnessDriverFieldProps {
  drivers: HarnessDriverInfo[];
  value: string;
  isLoading: boolean;
  isError: boolean;
  isFetching: boolean;
  errorMessage: string | null;
  onRetry: () => void;
  onChange: (value: string) => void;
}

export function HarnessDriverField({
  drivers,
  value,
  isLoading,
  isError,
  isFetching,
  errorMessage,
  onRetry,
  onChange,
}: HarnessDriverFieldProps) {
  const selected = drivers.find((driver) => driver.id === value) ?? null;
  return (
    <Field className="gap-1.5">
      <FieldLabel htmlFor="agent-engine-driver">Harness driver</FieldLabel>
      {isLoading ? <p className="text-muted-foreground text-xs">Loading harness drivers…</p> : null}
      {isError ? (
        <ErrorNotice
          title="Could not load harness drivers"
          message={errorMessage ?? undefined}
          actions={
            <ErrorNoticeAction icon={RefreshCwIcon} disabled={isFetching} onClick={onRetry}>
              Retry
            </ErrorNoticeAction>
          }
        />
      ) : null}
      {!isLoading && !isError && drivers.length === 0 ? (
        <p className="rounded-md border border-dashed px-2 py-2 text-muted-foreground text-xs">
          No harness drivers are installed or available.
        </p>
      ) : null}
      {!isLoading && !isError && (drivers.length > 0 || value !== '') ? (
        <DriverSelect value={value} drivers={drivers} onChange={onChange} />
      ) : null}
      {selected ? <DriverStatus driver={selected} /> : null}
      {selected?.hint ? (
        <p className="text-muted-foreground text-xs leading-snug">{selected.hint}</p>
      ) : null}
    </Field>
  );
}
