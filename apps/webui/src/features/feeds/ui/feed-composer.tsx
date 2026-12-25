import type { CreateFeedEntryBody, FeedSeverity } from '@harnesys/contracts';
import { PaperclipIcon, PenLineIcon, SendIcon, XIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Input } from '@/shared/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/shared/ui/select';
import { Spinner } from '@/shared/ui/spinner';
import { Textarea } from '@/shared/ui/textarea';
import { toast } from '@/shared/ui/toast';
import { useCreateFeedEntry, useUploadFeedAttachment } from '../feeds-queries';
import { feedErrorMessage } from '../model/feed-errors';
import { FEED_SEVERITIES, FEED_SEVERITY_LABELS } from '../model/feed-rules-helpers';

type SeverityChoice = 'default' | FeedSeverity;

function parseSeverityChoice(value: string | null): SeverityChoice {
  if (value === 'info' || value === 'success' || value === 'warning' || value === 'error') {
    return value;
  }
  return 'default';
}

export function FeedComposer({ orgId, feedId }: { orgId: string; feedId: string }) {
  const createEntry = useCreateFeedEntry(orgId, feedId);
  const uploadAttachment = useUploadFeedAttachment(orgId, feedId);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [severity, setSeverity] = useState<SeverityChoice>('default');
  const [tags, setTags] = useState<string[]>([]);
  const [tagDraft, setTagDraft] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const addTag = (raw: string): void => {
    const parts = raw
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length === 0) {
      return;
    }
    setTags((prev) => [...new Set([...prev, ...parts])].slice(0, 30));
  };

  const submit = async (): Promise<void> => {
    const trimmedTitle = title.trim();
    if (!trimmedTitle || submitting) {
      return;
    }
    setSubmitting(true);
    try {
      const payload: CreateFeedEntryBody = {
        title: trimmedTitle,
        body,
        blocks: [],
        tags,
        ...(severity === 'default' ? {} : { severity }),
      };
      const entry = await createEntry.mutateAsync(payload);
      const failures: string[] = [];
      for (const file of files) {
        try {
          await uploadAttachment.mutateAsync({ entryId: entry.id, file });
        } catch (error) {
          failures.push(`${file.name}: ${feedErrorMessage(error, 'upload failed')}`);
        }
      }
      setTitle('');
      setBody('');
      setSeverity('default');
      setTags([]);
      setTagDraft('');
      setFiles([]);
      if (failures.length > 0) {
        toast.add({
          title: 'Entry posted, but some attachments failed',
          description: failures.join('; '),
          type: 'warning',
        });
      } else {
        toast.add({ title: 'Entry posted', type: 'success' });
      }
    } catch (error) {
      toast.add({
        title: 'Could not post entry',
        description: feedErrorMessage(error, 'Request failed'),
        type: 'error',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <section
      className="rounded-xl border border-border bg-card p-3 text-card-foreground shadow-xs"
      data-testid="feed-composer"
    >
      <div className="flex items-center gap-1.5 pb-2 font-medium text-[11px] text-muted-foreground uppercase tracking-wide">
        <PenLineIcon className="size-3.5" aria-hidden />
        Post to this feed
      </div>
      <Input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        placeholder="Entry title"
        aria-label="Entry title"
        className="h-8 text-sm"
        data-testid="feed-composer-title"
      />
      <Textarea
        value={body}
        onChange={(event) => setBody(event.target.value)}
        placeholder="Write markdown…"
        aria-label="Entry body"
        rows={3}
        className="mt-2 min-h-20 text-sm"
        data-testid="feed-composer-body"
      />
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <Select value={severity} onValueChange={(value) => setSeverity(parseSeverityChoice(value))}>
          <SelectTrigger size="sm" className="w-32" aria-label="Severity">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value="default">Default severity</SelectItem>
            {FEED_SEVERITIES.map((item) => (
              <SelectItem key={item} value={item}>
                {FEED_SEVERITY_LABELS[item]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex min-w-44 flex-1 flex-wrap items-center gap-1.5">
          {tags.map((tag) => (
            <span
              key={tag}
              className="inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 py-0.5 pr-1 pl-2 text-[11px]"
            >
              {tag}
              <button
                type="button"
                aria-label={`Remove tag ${tag}`}
                className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setTags((prev) => prev.filter((item) => item !== tag))}
              >
                <XIcon className="size-2.5" aria-hidden />
              </button>
            </span>
          ))}
          <Input
            value={tagDraft}
            onChange={(event) => setTagDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' || event.key === ',') {
                event.preventDefault();
                addTag(tagDraft);
                setTagDraft('');
              }
            }}
            onBlur={() => {
              if (tagDraft.trim().length > 0) {
                addTag(tagDraft);
                setTagDraft('');
              }
            }}
            placeholder="Add tag (Enter)"
            aria-label="Add tag"
            className="h-7 w-32 flex-1 text-xs"
            data-testid="feed-composer-tag"
          />
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="gap-1.5"
          onClick={() => fileInputRef.current?.click()}
          data-testid="feed-composer-attach"
        >
          <PaperclipIcon className="size-3.5" />
          Attach
        </Button>
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          data-testid="feed-composer-file-input"
          onChange={(event) => {
            const picked = Array.from(event.target.files ?? []);
            if (picked.length > 0) {
              setFiles((prev) => [...prev, ...picked]);
            }
            event.target.value = '';
          }}
        />
        <Button
          type="button"
          size="sm"
          className="ml-auto gap-1.5"
          disabled={title.trim().length === 0 || submitting}
          onClick={() => void submit()}
          data-testid="feed-composer-submit"
        >
          {submitting ? <Spinner className="size-3.5" /> : <SendIcon className="size-3.5" />}
          {submitting ? 'Posting…' : 'Post'}
        </Button>
      </div>
      {files.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5 border-border border-t pt-2">
          {files.map((file, index) => (
            <span
              key={`${file.name}:${file.size}:${index}`}
              className="inline-flex items-center gap-1 rounded-md border border-border bg-muted/30 px-2 py-0.5 text-[11px]"
            >
              <PaperclipIcon className="size-3 text-muted-foreground" aria-hidden />
              <span className="max-w-40 truncate">{file.name}</span>
              <button
                type="button"
                aria-label={`Remove ${file.name}`}
                className="inline-flex size-4 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
                onClick={() => setFiles((prev) => prev.filter((_, i) => i !== index))}
              >
                <XIcon className="size-2.5" aria-hidden />
              </button>
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
