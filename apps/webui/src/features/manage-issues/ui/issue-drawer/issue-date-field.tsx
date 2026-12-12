import { CalendarIcon, XIcon } from 'lucide-react';
import { useState } from 'react';
import { useOrgTimeZone } from '@/features/switch-org/org-time-zone';
import { formatClock, formatFullDate } from '@/shared/lib/format-clock';
import {
  browserLocalDateFromDayKey,
  browserLocalDayKey,
  dayKeyInTimeZone,
  isDateOnlyValue,
  zonedDateTimeParts,
  zonedDateTimeToIso,
} from '@/shared/lib/time-zone';
import { cn } from '@/shared/lib/utils';
import { Button } from '@/shared/ui/button';
import { Calendar } from '@/shared/ui/calendar';
import { Input } from '@/shared/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/shared/ui/popover';

export interface IssueDateFieldProps {
  value: string | null;
  onChange: (value: string | null) => void;
  emptyLabel: string;
  testIdPrefix: string;
  readOnly?: boolean;
}

interface IssueDateValue {
  dayKey: string;
  hasTime: boolean;
  hours: number;
  minutes: number;
}

interface ClockValue {
  hours: number;
  minutes: number;
}

function parseIssueDate(value: string, timeZone: string): IssueDateValue | null {
  if (isDateOnlyValue(value)) {
    return browserLocalDateFromDayKey(value)
      ? { dayKey: value, hasTime: false, hours: 0, minutes: 0 }
      : null;
  }
  const parts = zonedDateTimeParts(timeZone, value);
  if (!parts) {
    return null;
  }
  return { dayKey: parts.dayKey, hasTime: true, hours: parts.hours, minutes: parts.minutes };
}

function padClock(value: number): string {
  return String(value).padStart(2, '0');
}

function clockInputValue(entry: IssueDateValue | null): string {
  return entry ? `${padClock(entry.hours)}:${padClock(entry.minutes)}` : '';
}

function parseClockInput(value: string): ClockValue | null {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) {
    return null;
  }
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  return hours > 23 || minutes > 59 ? null : { hours, minutes };
}

export function IssueDateField({
  value,
  onChange,
  emptyLabel,
  testIdPrefix,
  readOnly = false,
}: IssueDateFieldProps) {
  const timeZone = useOrgTimeZone();
  const [open, setOpen] = useState(false);
  const entry = value ? parseIssueDate(value, timeZone) : null;
  const valid = entry ? (browserLocalDateFromDayKey(entry.dayKey) ?? undefined) : undefined;
  const zoneToday = browserLocalDateFromDayKey(dayKeyInTimeZone(timeZone, new Date())) ?? undefined;

  const pick = (date: Date | undefined): void => {
    if (!date) {
      onChange(null);
      return;
    }
    const dayKey = browserLocalDayKey(date);
    if (entry && !entry.hasTime && entry.dayKey === dayKey) {
      onChange(dayKey);
      setOpen(false);
      return;
    }
    const clock = entry ?? zonedDateTimeParts(timeZone, new Date().toISOString());
    if (clock) {
      const iso = zonedDateTimeToIso(timeZone, dayKey, {
        hours: clock.hours,
        minutes: clock.minutes,
        seconds: 0,
      });
      if (iso !== null) {
        onChange(iso);
      }
    }
    setOpen(false);
  };

  const changeTime = (next: string): void => {
    const clock = parseClockInput(next);
    if (!clock) {
      return;
    }
    const dayKey = entry?.dayKey ?? dayKeyInTimeZone(timeZone, new Date());
    const iso = zonedDateTimeToIso(timeZone, dayKey, { ...clock, seconds: 0 });
    if (iso !== null) {
      onChange(iso);
    }
  };

  let display = emptyLabel;
  if (entry && value) {
    display = entry.hasTime
      ? `${formatFullDate(value, timeZone)}, ${formatClock(value, timeZone)}`
      : formatFullDate(entry.dayKey, timeZone);
  }

  return (
    <Popover
      open={!readOnly && open}
      onOpenChange={(next) => {
        if (!readOnly) {
          setOpen(next);
        }
      }}
    >
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            disabled={readOnly}
            className={cn(
              'w-full justify-start gap-2 font-normal text-xs',
              !entry && 'text-muted-foreground',
            )}
            data-testid={`${testIdPrefix}-date`}
          >
            <CalendarIcon className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate text-left tabular-nums">{display}</span>
          </Button>
        }
      />
      <PopoverContent align="start" sideOffset={4} className="w-auto gap-1 p-2">
        <Calendar
          mode="single"
          captionLayout="dropdown"
          timeZone={timeZone}
          selected={valid}
          defaultMonth={valid ?? zoneToday}
          onSelect={pick}
          data-testid={`${testIdPrefix}-calendar`}
        />
        <div className="flex items-center gap-2 px-1">
          <Input
            type="time"
            step="60"
            aria-label="Time"
            className="w-28 tabular-nums"
            value={clockInputValue(entry)}
            disabled={readOnly}
            onChange={(event) => {
              changeTime(event.target.value);
            }}
            data-testid={`${testIdPrefix}-time`}
          />
          {value ? (
            <Button
              variant="ghost"
              size="xs"
              disabled={readOnly}
              className="ml-auto justify-center text-muted-foreground"
              onClick={() => {
                onChange(null);
                setOpen(false);
              }}
              data-testid={`${testIdPrefix}-clear`}
            >
              <XIcon className="size-3" />
              Clear
            </Button>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
