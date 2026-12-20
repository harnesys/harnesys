import { useState } from 'react';
import { Field, FieldDescription, FieldLabel } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import {
  formatJsonText,
  jsonSchemaErrorMessages,
  jsonSchemaFieldId,
  jsonSchemaPathKey,
} from '../model/json-schema-form-model';
import { jsonSchemaDescription, jsonSchemaTitle } from '../model/json-schema-resolve';
import { parseJsonText } from '../model/json-schema-validate';
import { JsonSchemaErrorList, JsonSchemaRequiredMark } from './json-schema-field-bits';
import type { JsonSchemaFieldProps } from './json-schema-field-types';

export function JsonSchemaJsonField(props: JsonSchemaFieldProps) {
  const {
    schema,
    root,
    value,
    onChange,
    errors,
    path,
    label,
    required,
    hideLabel = false,
    disabled = false,
    readOnly = false,
    idPrefix,
    testIdPrefix,
  } = props;
  const [text, setText] = useState(() => formatJsonText(value));
  const [parseError, setParseError] = useState<string | null>(null);
  const title = jsonSchemaTitle(schema, root) ?? label;
  const description = jsonSchemaDescription(schema, root);
  const messages = jsonSchemaErrorMessages(errors, path);
  const id = jsonSchemaFieldId(idPrefix, path);
  const testId = `${testIdPrefix}-json-${jsonSchemaPathKey(path) || 'root'}`;
  const allMessages = parseError === null ? messages : [parseError, ...messages];
  const handleChange = (next: string) => {
    setText(next);
    const parsed = parseJsonText(next);
    if (!parsed.ok) {
      setParseError(parsed.error);
      return;
    }
    setParseError(null);
    onChange(parsed.value);
  };
  return (
    <Field data-invalid={allMessages.length > 0 ? true : undefined} data-testid={testId}>
      {hideLabel || title === undefined ? null : (
        <FieldLabel htmlFor={id}>
          {title}
          {required === true ? <JsonSchemaRequiredMark /> : null}
        </FieldLabel>
      )}
      {description === undefined ? null : <FieldDescription>{description}</FieldDescription>}
      <Textarea
        id={id}
        rows={5}
        className="font-mono text-xs"
        value={text}
        disabled={disabled || readOnly}
        aria-invalid={allMessages.length > 0 ? true : undefined}
        placeholder='{ "key": "value" }'
        onChange={(event) => handleChange(event.target.value)}
        data-testid={id}
      />
      <JsonSchemaErrorList messages={allMessages} />
    </Field>
  );
}
