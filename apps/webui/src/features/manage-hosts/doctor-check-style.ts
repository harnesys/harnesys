import type { DoctorCheckStatus } from '@harnesys/contracts';
import { AlertTriangleIcon, CheckCircle2Icon, InfoIcon, XCircleIcon } from 'lucide-react';

export const DOCTOR_CHECK_ICONS: Record<DoctorCheckStatus, typeof CheckCircle2Icon> = {
  ok: CheckCircle2Icon,
  warn: AlertTriangleIcon,
  fail: XCircleIcon,
  info: InfoIcon,
};

export const DOCTOR_CHECK_TONES: Record<DoctorCheckStatus, string> = {
  ok: 'text-status-ok',
  warn: 'text-status-warn',
  fail: 'text-destructive',
  info: 'text-muted-foreground',
};
