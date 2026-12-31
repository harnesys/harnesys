import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import {
  jsonSchemaErrorMessages,
  jsonSchemaFieldId,
  jsonSchemaPathKey,
} from '../model/json-schema-form-model';
import {
  jsonSchemaDescription,
  jsonSchemaEffectiveFormSchema,
  jsonSchemaKind,
  jsonSchemaObjectProperties,
  jsonSchemaTitle,
  resolvedJsonSchemaObject,
} from '../model/json-schema-resolve';
import { JsonSchemaArrayField } from './json-schema-array-field';
import { JsonSchemaErrorList, JsonSchemaRequiredMark } from './json-schema-field-bits';
import type { JsonSchemaFieldProps } from './json-schema-field-types';
import { JsonSchemaJsonField } from './json-schema-json-field';
import { JsonSchemaObjectField } from './json-schema-object-field';
import { JsonSchemaPrimitiveControl } from './json-schema-primitive-control';

export function JsonSchemaField(props: JsonSchemaFieldProps) {
  const {
    schema,
    root,
    value,
    onChange,
    path,
    errors,
    disabled = false,
    readOnly = false,
    idPrefix,
    testIdPrefix,
    label,
    required,
    hideLabel = false,
  } = props;
  const depth = props.depth ?? 0;
  const formSchema = jsonSchemaEffectiveFormSchema(schema, root);
  const kind = jsonSchemaKind(formSchema, root);
  if (kind === 'object') {
    if (depth > 0 && jsonSchemaObjectProperties(formSchema, root).length === 0) {
      return <JsonSchemaJsonField {...props} depth={depth} />;
    }
    return <JsonSchemaObjectField {...props} depth={depth} renderField={JsonSchemaField} />;
  }
  if (kind === 'array') {
    return <JsonSchemaArrayField {...props} depth={depth} renderField={JsonSchemaField} />;
  }
  if (kind === 'unknown') {
    return <JsonSchemaJsonField {...props} depth={depth} />;
  }
  const resolved = resolvedJsonSchemaObject(formSchema, root) ?? {};
  const title = jsonSchemaTitle(formSchema, root) ?? label;
  const description = jsonSchemaDescription(formSchema, root);
  const messages = jsonSchemaErrorMessages(errors, path);
  const id = jsonSchemaFieldId(idPrefix, path);
  const key = jsonSchemaPathKey(path) || 'root';
  return (
    <Field
      data-invalid={messages.length > 0 ? true : undefined}
      data-testid={`${testIdPrefix}-field-${key}`}
    >
      {hideLabel || title === undefined ? null : (
        <FieldLabel htmlFor={id}>
          {title}
          {required === true ? <JsonSchemaRequiredMark /> : null}
        </FieldLabel>
      )}
      {description === undefined ? null : <FieldDescription>{description}</FieldDescription>}
      <JsonSchemaPrimitiveControl
        schema={resolved}
        root={root}
        kind={kind}
        value={value}
        onChange={onChange}
        id={id}
        disabled={disabled || readOnly}
        testId={id}
        hasError={messages.length > 0}
      />
      <JsonSchemaErrorList messages={messages} />
    </Field>
  );
}
