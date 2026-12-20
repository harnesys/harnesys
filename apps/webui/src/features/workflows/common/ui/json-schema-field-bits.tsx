import { FieldError } from '@/shared/ui/field';

export function JsonSchemaRequiredMark() {
  return <span className="text-destructive"> *</span>;
}

export interface JsonSchemaErrorListProps {
  messages: readonly string[];
}

export function JsonSchemaErrorList({ messages }: JsonSchemaErrorListProps) {
  if (messages.length === 0) {
    return null;
  }
  if (messages.length === 1) {
    return <FieldError>{messages[0]}</FieldError>;
  }
  return (
    <FieldError>
      <ul className="ml-4 flex list-disc flex-col gap-0.5">
        {messages.map((message, index) => (
          <li key={`${index}-${message}`}>{message}</li>
        ))}
      </ul>
    </FieldError>
  );
}
