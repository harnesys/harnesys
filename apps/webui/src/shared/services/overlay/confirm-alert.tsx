import { Trash2Icon } from 'lucide-react';
import { AlertDialogAction, AlertDialogCancel, AlertDialogFooter } from '@/shared/ui/alert-dialog';
import type { AlertComponentProps } from './types';
export type ConfirmAlertVariant =
  | 'default'
  | 'destructive'
  | 'outline'
  | 'secondary'
  | 'ghost'
  | 'link';
export interface ConfirmAlertData {
  confirmText?: string;
  cancelText?: string;
  variant?: ConfirmAlertVariant;
}
export function ConfirmAlert({ onResolve, data }: AlertComponentProps<boolean, ConfirmAlertData>) {
  const { confirmText = 'Confirm', cancelText = 'Cancel', variant = 'default' } = data ?? {};
  const isDelete =
    variant === 'destructive' && /^(delete|remove|uninstall|detach)\b/i.test(confirmText.trim());
  return (
    <AlertDialogFooter>
      <AlertDialogCancel onClick={() => onResolve?.(false)}>{cancelText}</AlertDialogCancel>
      <AlertDialogAction variant={variant} onClick={() => onResolve?.(true)}>
        {isDelete ? <Trash2Icon /> : null}
        {confirmText}
      </AlertDialogAction>
    </AlertDialogFooter>
  );
}
