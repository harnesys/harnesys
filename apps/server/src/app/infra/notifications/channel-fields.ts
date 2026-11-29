import type { FieldSpec as ContractFieldSpec } from '@harnesys/contracts';
import type { FieldSpec as SdkFieldSpec } from '@harnesys/sdk';

export function mapChannelFields(fields: readonly SdkFieldSpec[]): ContractFieldSpec[] {
  return fields.map(mapChannelField);
}

function mapChannelField(field: SdkFieldSpec): ContractFieldSpec {
  const { default: value, fields: children, ...rest } = field;
  return {
    ...rest,
    ...(value === undefined || value === null ? {} : { default: value }),
    ...(children === undefined ? {} : { fields: mapChannelFields(children) }),
  };
}
