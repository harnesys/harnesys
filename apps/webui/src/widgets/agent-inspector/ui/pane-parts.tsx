import { FolderTypeIcon } from '@/shared/ui/icons';
import { SectionEmpty } from './section';

export function PaneHint({ text }: { text: string }) {
  return <SectionEmpty>{text}</SectionEmpty>;
}

export function EntryIcon({ open }: { open: boolean }) {
  return <FolderTypeIcon open={open} size="md" />;
}
