import { AddonError, type ToolHandler } from '@harnesys/sdk';

export const MESSAGE_ACTIONS = [
  'search',
  'read',
  'read_thread',
  'send',
  'delete',
  'save_attachment',
] as const;

type MessageAction = (typeof MESSAGE_ACTIONS)[number];

export type MessageActionHandlers = Record<MessageAction, ToolHandler>;

export function createMessageActionTool(handlers: MessageActionHandlers): ToolHandler {
  return async (input, ctx) => {
    const action = input.action;
    if (typeof action !== 'string' || !isMessageAction(action)) {
      throw new AddonError('invalid_params', {
        detail: `unknown action: ${JSON.stringify(action)}; valid actions: ${MESSAGE_ACTIONS.join(', ')}`,
      });
    }
    return await handlers[action](input, ctx);
  };
}

function isMessageAction(value: string): value is MessageAction {
  return (MESSAGE_ACTIONS as readonly string[]).includes(value);
}
