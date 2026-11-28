import { GUARD_CHECK_TYPES, GUARD_ON_FAIL } from '@harnesys/contracts';

export const BOARD_RULE_GUARDS_SCHEMA = {
  type: 'array',
  description:
    'Checks required before the rule dispatches an agent. A failing guard with onFail=block/needs_owner stops the dispatch and sets a visible blockedReason on the issue; onFail=skip quietly suppresses this attempt (no blockedReason banner, only a suppressed fireTrail entry) and the reconciler retries it on later ticks. Checks: has_source, has_branch, has_label/has_not_label (labelId), no_open_blockers.',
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
