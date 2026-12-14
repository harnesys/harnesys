import type { GuardPolicy } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/shared/ui/badge';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';

export function SignalFloorsEditor({
  policy,
  update,
}: {
  policy: GuardPolicy;
  update: (patch: Partial<GuardPolicy>) => void;
}) {
  const floors = Object.entries(policy.signalFloors).sort(([left], [right]) =>
    left.localeCompare(right),
  );
  const setFloor = (id: string, value: number): void => {
    update({ signalFloors: { ...policy.signalFloors, [id]: value } });
  };
  const removeFloor = (id: string): void => {
    const next = { ...policy.signalFloors };
    delete next[id];
    update({ signalFloors: next });
  };

  return (
    <div className="flex w-full flex-col gap-2">
      <div className="overflow-hidden rounded-lg border">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b bg-muted/40 text-left text-[11px] text-muted-foreground uppercase tracking-wide">
              <th className="px-3 py-2 font-medium">Signal</th>
              <th className="w-28 px-3 py-2 font-medium">Floor</th>
              <th className="w-12 px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {floors.length === 0 ? (
              <tr>
                <td colSpan={3} className="px-3 py-4 text-center text-muted-foreground text-xs">
                  No signal floors; every hit uses the global threshold.
                </td>
              </tr>
            ) : (
              floors.map(([id, floor]) => (
                <tr key={id} className="border-b last:border-b-0">
                  <td className="px-3 py-2">
                    <Badge variant="secondary" className="font-mono font-normal">
                      {id}
                    </Badge>
                  </td>
                  <td className="px-3 py-2">
                    <Input
                      type="number"
                      min={0}
                      max={1}
                      step={0.05}
                      className="h-8 w-24"
                      value={floor}
                      data-testid={`content-guard-floor-${id}`}
                      onChange={(event) => {
                        const value = Number(event.target.value);
                        if (Number.isFinite(value) && value >= 0 && value <= 1) {
                          setFloor(id, value);
                        }
                      }}
                    />
                  </td>
                  <td className="px-3 py-2 text-right">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`Remove floor for ${id}`}
                      onClick={() => removeFloor(id)}
                    >
                      <Trash2Icon className="size-3.5" />
                    </Button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <AddFloorForm existing={Object.keys(policy.signalFloors)} onAdd={setFloor} />
    </div>
  );
}

function AddFloorForm({
  existing,
  onAdd,
}: {
  existing: readonly string[];
  onAdd: (id: string, floor: number) => void;
}) {
  const [id, setId] = useState('');
  const [floor, setFloor] = useState('0.5');
  const normalized = id.trim();
  const value = Number(floor);
  const valid =
    normalized.length > 0 &&
    !existing.includes(normalized) &&
    Number.isFinite(value) &&
    value >= 0 &&
    value <= 1;

  const add = (): void => {
    if (!valid) {
      return;
    }
    onAdd(normalized, value);
    setId('');
    setFloor('0.5');
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        value={id}
        placeholder="signal id, e.g. transcript-directive"
        className="h-8 max-w-sm flex-1 font-mono text-xs"
        data-testid="content-guard-floor-id"
        onChange={(event) => setId(event.target.value)}
      />
      <Input
        value={floor}
        type="number"
        min={0}
        max={1}
        step={0.05}
        className="h-8 w-24"
        data-testid="content-guard-floor-value"
        onChange={(event) => setFloor(event.target.value)}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={!valid}
        data-testid="content-guard-floor-add"
        onClick={add}
      >
        <PlusIcon className="size-3" /> Add floor
      </Button>
    </div>
  );
}
