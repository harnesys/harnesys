import { PlusIcon, Trash2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldTitle } from '@/shared/ui/field';
import { initialJsonSchemaValue } from '../model/json-schema-defaults';
import { jsonSchemaErrorMessages, jsonSchemaPathKey } from '../model/json-schema-form-model';
import {
  jsonSchemaArrayItemSchema,
  jsonSchemaDescription,
  jsonSchemaTitle,
} from '../model/json-schema-resolve';
import { JsonSchemaErrorList, JsonSchemaRequiredMark } from './json-schema-field-bits';
import type { JsonSchemaFieldProps, JsonSchemaFieldRenderer } from './json-schema-field-types';

export interface JsonSchemaArrayFieldProps extends JsonSchemaFieldProps {
  renderField: JsonSchemaFieldRenderer;
}

export function JsonSchemaArrayField(props: JsonSchemaArrayFieldProps) {
  const {
    schema,
    root,
    value,
    onChange,
    errors,
    path,
    label,
    required,
    disabled = false,
    readOnly = false,
    idPrefix,
    testIdPrefix,
  } = props;
  const depth = props.depth ?? 0;
  const items = Array.isArray(value) ? value : [];
  const itemSchema = jsonSchemaArrayItemSchema(schema, root);
  const title = jsonSchemaTitle(schema, root) ?? label;
  const description = jsonSchemaDescription(schema, root);
  const messages = jsonSchemaErrorMessages(errors, path);
  const key = jsonSchemaPathKey(path) || 'root';
  const locked = disabled || readOnly;
  const updateItem = (index: number, next: unknown) => {
    const copy = [...items];
    copy[index] = next;
    onChange(copy);
  };
  const removeItem = (index: number) => {
    onChange(items.filter((_, itemIndex) => itemIndex !== index));
  };
  const addItem = () => {
    onChange([...items, initialJsonSchemaValue(itemSchema, root)]);
  };
  return (
    <Field
      data-invalid={messages.length > 0 ? true : undefined}
      data-testid={`${testIdPrefix}-array-${key}`}
    >
      {title === undefined ? null : (
        <FieldTitle className="text-sm">
          {title}
          {required === true ? <JsonSchemaRequiredMark /> : null}
        </FieldTitle>
      )}
      {description === undefined ? null : <FieldDescription>{description}</FieldDescription>}
      <div className="flex flex-col gap-2">
        {items.map((item, index) => (
          <div
            key={index}
            className="flex items-start gap-1.5"
            data-testid={`${testIdPrefix}-array-item-${key}-${index}`}
          >
            <div className="min-w-0 flex-1">
              {props.renderField({
                schema: itemSchema,
                root,
                value: item,
                onChange: (next) => updateItem(index, next),
                path: [...path, index],
                errors,
                disabled,
                readOnly,
                idPrefix,
                testIdPrefix,
                label: `Item ${index + 1}`,
                required: false,
                depth: depth + 1,
              })}
            </div>
            {locked ? null : (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                className="mt-0.5 shrink-0"
                aria-label={`Remove item ${index + 1}`}
                onClick={() => removeItem(index)}
                data-testid={`${testIdPrefix}-remove-item-${key}-${index}`}
              >
                <Trash2Icon />
              </Button>
            )}
          </div>
        ))}
        {locked ? null : (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={addItem}
            data-testid={`${testIdPrefix}-add-item-${key}`}
          >
            <PlusIcon />
            Add item
          </Button>
        )}
        <JsonSchemaErrorList messages={messages} />
      </div>
    </Field>
  );
}
