import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import type { EditableMemoryIsolation } from '../model/suite-draft-types';

const SHARED_OPTIONS: Array<{ value: EditableMemoryIsolation; label: string }> = [
  { value: 'shared', label: 'Shared' },
  { value: 'ephemeral', label: 'Ephemeral' },
];

export const MEMORY_ISOLATION_HINT =
  'Shared keeps memory across turns, repeats and cases. Ephemeral gives each trial a fresh memory.';

export function MemoryIsolationSelect({
  id,
  value,
  allowInherit,
  onChange,
}: {
  id: string;
  value: EditableMemoryIsolation;
  allowInherit: boolean;
  onChange: (next: EditableMemoryIsolation) => void;
}) {
  const options = allowInherit
    ? [{ value: '' as EditableMemoryIsolation, label: 'Inherit from suite' }, ...SHARED_OPTIONS]
    : [{ value: '' as EditableMemoryIsolation, label: 'Default' }, ...SHARED_OPTIONS];
  return (
    <Select
      items={options}
      value={value}
      onValueChange={(next) => {
        if (next === '' || next === 'shared' || next === 'ephemeral') {
          onChange(next);
        }
      }}
    >
      <SelectTrigger id={id} className="w-full" aria-label="Memory isolation">
        <SelectValue />
      </SelectTrigger>
      <SelectContent align="start">
        {options.map((option) => (
          <SelectItem key={option.value || 'default'} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
