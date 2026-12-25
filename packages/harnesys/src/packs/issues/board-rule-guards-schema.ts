import { GUARD_CHECK_TYPES, GUARD_ON_FAIL } from '@harnesys/contracts';

export const BOARD_RULE_GUARDS_SCHEMA = {
  type: 'array',
  description:
    'Guards before dispatch: block|needs_owner sets blockedReason; skip suppresses; *label checks take labelId.',
  items: {
    type: 'object',
    properties: {
      check: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: [...GUARD_CHECK_TYPES] },
          labelId: { type: 'string' },
        },
        required: ['type'],
      },
      onFail: { type: 'string', enum: [...GUARD_ON_FAIL] },
      reason: { type: 'string' },
    },
    required: ['check', 'onFail'],
  },
};
