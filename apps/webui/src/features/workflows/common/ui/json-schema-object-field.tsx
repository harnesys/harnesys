import { jsonSchemaErrorMessages, jsonSchemaPathKey } from '../model/json-schema-form-model';
import {
  jsonSchemaDescription,
  jsonSchemaObjectProperties,
  jsonSchemaTitle,
} from '../model/json-schema-resolve';
import { isPlainJsonObject, type JsonSchema } from '../model/json-schema-types';
import { JsonSchemaErrorList, JsonSchemaRequiredMark } from './json-schema-field-bits';
import type { JsonSchemaFieldProps, JsonSchemaFieldRenderer } from './json-schema-field-types';

export interface JsonSchemaObjectFieldProps extends JsonSchemaFieldProps {
  renderField: JsonSchemaFieldRenderer;
}

interface ChildFieldInput {
  key: string;
  schema: JsonSchema;
  required: boolean;
  value: unknown;
  onChange: (next: unknown) => void;
}

function childProps(
  props: JsonSchemaObjectFieldProps,
  child: ChildFieldInput,
): JsonSchemaFieldProps {
  return {
    schema: child.schema,
    root: props.root,
    value: child.value,
    onChange: child.onChange,
    path: [...props.path, child.key],
    errors: props.errors,
    disabled: props.disabled,
    readOnly: props.readOnly,
    idPrefix: props.idPrefix,
    testIdPrefix: props.testIdPrefix,
    label: child.key,
    required: child.required,
    depth: (props.depth ?? 0) + 1,
  };
}

export function JsonSchemaObjectField(props: JsonSchemaObjectFieldProps) {
  const { schema, root, value, onChange, errors, path, label, required } = props;
  const depth = props.depth ?? 0;
  const properties = jsonSchemaObjectProperties(schema, root);
  const title = jsonSchemaTitle(schema, root) ?? label;
  const description = jsonSchemaDescription(schema, root);
  const messages = jsonSchemaErrorMessages(errors, path);
  const current = isPlainJsonObject(value) ? value : {};
  const updateProperty = (key: string, next: unknown) => {
    const nextValue: Record<string, unknown> = { ...current };
    if (next === undefined) {
      delete nextValue[key];
    } else {
      nextValue[key] = next;
    }
    onChange(nextValue);
  };
  const children = properties.map((property) =>
    props.renderField(
      childProps(props, {
        key: property.key,
        schema: property.schema,
        required: property.required,
        value: current[property.key],
        onChange: (next) => updateProperty(property.key, next),
      }),
    ),
  );
  const body = (
    <div className="flex flex-col gap-3">
      {properties.length === 0 && depth === 0 ? (
        <p className="text-muted-foreground text-xs">No inputs required.</p>
      ) : null}
      {children}
      <JsonSchemaErrorList messages={messages} />
    </div>
  );
  const testId = `${props.testIdPrefix}-object-${jsonSchemaPathKey(path) || 'root'}`;
  if (depth === 0) {
    return (
      <div className="flex flex-col gap-2" data-testid={testId}>
        {title === undefined && description === undefined ? null : (
          <div className="flex flex-col gap-0.5">
            {title === undefined ? null : <h3 className="font-medium text-sm">{title}</h3>}
            {description === undefined ? null : (
              <p className="text-muted-foreground text-xs">{description}</p>
            )}
          </div>
        )}
        {body}
      </div>
    );
  }
  return (
    <fieldset
      className="flex min-w-0 flex-col gap-2.5 rounded-lg border border-border/60 p-3"
      data-testid={testId}
    >
      <legend className="px-1 font-medium text-muted-foreground text-xs">
        {title ?? 'Object'}
        {required === true ? <JsonSchemaRequiredMark /> : null}
      </legend>
      {description === undefined ? null : (
        <p className="text-muted-foreground text-xs">{description}</p>
      )}
      {body}
    </fieldset>
  );
}
