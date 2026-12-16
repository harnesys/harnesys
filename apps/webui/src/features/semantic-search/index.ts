import { dialog } from '@/shared/services/overlay';
import type { SemanticSearchOptions } from './model/semantic-search';
import { SemanticSearchDialog } from './ui/semantic-search-dialog';

export type { SemanticSearchOptions };

export function openSemanticSearchDialog(options: SemanticSearchOptions = {}) {
  return dialog.open(SemanticSearchDialog, {
    className: 'h-[55vh] sm:max-w-2xl',
    testId: 'semantic-search',
    data: options,
  });
}
