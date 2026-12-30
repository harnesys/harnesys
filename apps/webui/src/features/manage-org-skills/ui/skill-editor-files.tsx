import type { SkillFileContent } from '@harnesys/contracts';
import { FilePlus2Icon, Trash2Icon } from 'lucide-react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Textarea } from '@/shared/ui/textarea';

export function SkillEditorFiles({
  files,
  onAdd,
  onUpdate,
  onRemove,
}: {
  files: SkillFileContent[];
  onAdd(): void;
  onUpdate(index: number, patch: Partial<SkillFileContent>): void;
  onRemove(index: number): void;
}) {
  return (
    <>
      {files.length === 0 ? (
        <p className="text-muted-foreground text-xs">
          No supporting files. Keep long references next to SKILL.md and load them with load_skill.
        </p>
      ) : null}
      {files.map((file, index) => (
        <div
          key={index}
          className="flex flex-col gap-1 rounded-lg border p-2"
          data-testid={`skill-file-${index}`}
        >
          <div className="flex items-center gap-2">
            <Input
              value={file.path}
              className="font-mono text-xs"
              aria-label={`File ${index + 1} path`}
              onChange={(event) => onUpdate(index, { path: event.target.value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Remove file ${index + 1}`}
              onClick={() => onRemove(index)}
            >
              <Trash2Icon />
            </Button>
          </div>
          <Textarea
            value={file.content}
            aria-label={`File ${index + 1} content`}
            className="min-h-24 resize-y font-mono text-xs"
            onChange={(event) => onUpdate(index, { content: event.target.value })}
          />
        </div>
      ))}
      <Button type="button" variant="outline" size="sm" className="w-fit" onClick={onAdd}>
        <FilePlus2Icon data-icon="inline-start" />
        Add file
      </Button>
    </>
  );
}
