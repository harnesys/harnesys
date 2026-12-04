import type { DepartmentKind, DepartmentPublic, UpdateDepartmentBody } from '@harnesys/contracts';
import { type QueryClient, useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  DEPARTMENT_KIND_OPTIONS,
  type Department,
  departmentKindLabel,
} from '@/entities/department';
import { createDepartment, deleteDepartment, updateDepartment } from '@/features/manage-department';
import { alert } from '@/shared/services/overlay';
import { Button } from '@/shared/ui/button';
import { Field, FieldGroup, FieldLabel } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { SettingsErrorBanner } from '@/shared/ui/settings-kit';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { parentOptions, unitLabel } from '../model/structure';
import { departmentActionError } from '../model/structure-errors';

interface UnitDraft {
  name: string;
  description: string;
  kind: DepartmentKind;
  parentId: string | null;
}

async function persistUnit(
  queryClient: QueryClient,
  orgId: string,
  unit: Department | null,
  draft: UnitDraft,
): Promise<DepartmentPublic | null> {
  if (!unit) {
    return createDepartment(queryClient, orgId, {
      name: draft.name,
      kind: draft.kind,
      description: draft.description,
      parentId: draft.parentId,
    });
  }
  const body: UpdateDepartmentBody = {};
  if (draft.name !== unit.name) {
    body.name = draft.name;
  }
  if (draft.description !== unit.description) {
    body.description = draft.description;
  }
  if (draft.kind !== unit.kind) {
    body.kind = draft.kind;
  }
  if (draft.parentId !== unit.parentId) {
    body.parentId = draft.parentId;
  }
  if (Object.keys(body).length === 0) {
    return null;
  }
  return updateDepartment(queryClient, orgId, unit.id, body);
}

function saveLabel(pending: boolean, unit: Department | null): string {
  if (pending) {
    return 'Saving...';
  }
  return unit ? 'Save changes' : 'Create unit';
}

export function UnitEditor({
  orgId,
  departments,
  unit,
  canManage,
  onCreated,
  onDeleted,
  onCancel,
}: {
  orgId: string;
  departments: readonly Department[];
  unit: Department | null;
  canManage: boolean;
  onCreated: (departmentId: string) => void;
  onDeleted: () => void;
  onCancel?: () => void;
}) {
  const queryClient = useQueryClient();
  const [name, setName] = useState(unit?.name ?? '');
  const [description, setDescription] = useState(unit?.description ?? '');
  const [kind, setKind] = useState<DepartmentKind>(unit?.kind ?? 'department');
  const [parentId, setParentId] = useState<string | null>(unit?.parentId ?? null);
  const [error, setError] = useState<string | null>(null);
  const children = unit ? departments.filter((item) => item.parentId === unit.id) : [];
  const parentChoices = parentOptions(departments, unit?.id ?? null);
  const parentItems = {
    '': 'No parent (root)',
    ...Object.fromEntries(
      parentChoices.map((department) => [department.id, unitLabel(departments, department.id)]),
    ),
  };
  const kindItems = Object.fromEntries(
    DEPARTMENT_KIND_OPTIONS.map((option) => [option, departmentKindLabel(option)]),
  );

  const save = useMutation({
    mutationFn: () =>
      persistUnit(queryClient, orgId, unit, {
        name: name.trim(),
        description: description.trim(),
        kind,
        parentId,
      }),
    onSuccess: (record) => {
      setError(null);
      if (record && !unit) {
        toast.add({ title: 'Unit created', description: record.name });
        onCreated(record.id);
        return;
      }
      if (record) {
        toast.add({ title: 'Unit saved', description: record.name });
      }
    },
    onError: (err: unknown) => {
      setError(departmentActionError(err, departments, 'Could not save unit'));
    },
  });

  const remove = useMutation({
    mutationFn: () => {
      if (!unit) {
        return Promise.resolve();
      }
      return deleteDepartment(queryClient, orgId, unit.id);
    },
    onSuccess: () => {
      if (!unit) {
        return;
      }
      toast.add({ title: 'Unit deleted', description: unit.name });
      onDeleted();
    },
    onError: (err: unknown) => {
      setError(departmentActionError(err, departments, 'Could not delete unit'));
    },
  });

  const confirmRemove = () => {
    if (!unit) {
      return;
    }
    void alert
      .confirm({
        title: `Delete ${unit.name}?`,
        description:
          'Memberships and unit-scoped escalation policies are removed. Members and their agents stay.',
        confirmText: 'Delete unit',
        variant: 'destructive',
      })
      .then((confirmed) => {
        if (confirmed) {
          remove.mutate();
        }
      });
  };

  return (
    <div className="flex flex-col gap-4" data-testid="structure-unit-editor">
      {!canManage ? (
        <p className="rounded-md border border-border/60 bg-muted/30 px-2.5 py-2 text-muted-foreground text-xs leading-4">
          Read-only. Managing units requires the member.manage capability.
        </p>
      ) : null}
      <FieldGroup className="gap-3">
        <Field>
          <FieldLabel htmlFor="structure-unit-name">Name</FieldLabel>
          <Input
            id="structure-unit-name"
            value={name}
            disabled={!canManage}
            placeholder="Platform"
            data-testid="structure-unit-name"
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field>
            <FieldLabel>Kind</FieldLabel>
            <Select
              value={kind}
              items={kindItems}
              disabled={!canManage}
              onValueChange={(next) => setKind(next ?? 'department')}
            >
              <SelectTrigger className="w-full" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {DEPARTMENT_KIND_OPTIONS.map((option) => (
                  <SelectItem key={option} value={option}>
                    {departmentKindLabel(option)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Parent unit</FieldLabel>
            <Select
              value={parentId ?? ''}
              items={parentItems}
              disabled={!canManage}
              onValueChange={(next) => setParentId(next === '' || next === null ? null : next)}
            >
              <SelectTrigger className="w-full" size="sm">
                <SelectValue placeholder="No parent (root)" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">No parent (root)</SelectItem>
                {parentChoices.map((department) => (
                  <SelectItem key={department.id} value={department.id}>
                    {unitLabel(departments, department.id)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="structure-unit-description">Description</FieldLabel>
          <Textarea
            id="structure-unit-description"
            value={description}
            disabled={!canManage}
            placeholder="What this unit owns and how accountability works."
            className="min-h-20"
            data-testid="structure-unit-description"
            onChange={(event) => setDescription(event.target.value)}
          />
        </Field>
      </FieldGroup>
      {error ? <SettingsErrorBanner message={error} testId="structure-unit-error" /> : null}
      {canManage ? (
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={save.isPending || !name.trim()}
            data-testid="structure-unit-save"
            onClick={() => save.mutate()}
          >
            {saveLabel(save.isPending, unit)}
          </Button>
          {onCancel ? (
            <Button type="button" size="sm" variant="outline" onClick={onCancel}>
              Cancel
            </Button>
          ) : null}
          {unit ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto text-destructive hover:text-destructive"
              disabled={remove.isPending || children.length > 0}
              title={
                children.length > 0
                  ? 'Move or delete child units before deleting this one'
                  : 'Delete unit'
              }
              data-testid="structure-unit-delete"
              onClick={confirmRemove}
            >
              Delete
            </Button>
          ) : null}
        </div>
      ) : null}
      {unit && children.length > 0 ? (
        <p
          className="rounded-md border border-status-warn/40 bg-status-warn/10 px-2.5 py-2 text-status-warn text-xs leading-4"
          data-testid="structure-unit-children"
        >
          {children.length} child unit{children.length === 1 ? '' : 's'} must be moved or deleted
          before this unit can be deleted.
        </p>
      ) : null}
    </div>
  );
}
