import { CameraIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { Controller, type UseFormReturn } from 'react-hook-form';
import {
  AGENT_AVATAR_EMOJIS,
  AgentAvatar,
  type AgentAvatarEmoji,
  type AgentAvatarMode,
  initialsFromName,
} from '@/entities/agent';
import { avatarDataUrlFromFile } from '@/shared/lib/avatar-image';
import { Button } from '@/shared/ui/button';
import { ColorPicker } from '@/shared/ui/color-picker';
import { toast } from '@/shared/ui/toast';
import { ToggleGroup, ToggleGroupItem } from '@/shared/ui/toggle-group';
import type { AgentFieldsInput, AgentFieldsOutput } from '../model/agent-fields';

type AgentFieldsForm = UseFormReturn<AgentFieldsInput, unknown, AgentFieldsOutput>;

export function AgentAvatarPreviewField({ form }: { form: AgentFieldsForm }) {
  return (
    <Controller
      control={form.control}
      name="avatar"
      render={({ field: avatarField }) => (
        <Controller
          control={form.control}
          name="avatarMode"
          render={({ field: modeField }) => (
            <Controller
              control={form.control}
              name="avatarEmoji"
              render={({ field: emojiField }) => (
                <AgentAvatarField
                  name={form.watch('name')}
                  color={form.watch('color') ?? null}
                  value={avatarField.value ?? null}
                  mode={modeField.value}
                  emoji={emojiField.value}
                  onModeChange={modeField.onChange}
                  onChange={avatarField.onChange}
                />
              )}
            />
          )}
        />
      )}
    />
  );
}

export function AgentAvatarSettings({ form }: { form: AgentFieldsForm }) {
  return (
    <>
      <Controller
        control={form.control}
        name="avatarMode"
        render={({ field: modeField }) => (
          <Controller
            control={form.control}
            name="avatarEmoji"
            render={({ field: emojiField }) => (
              <AvatarModeRow
                name={form.watch('name')}
                color={form.watch('color') ?? null}
                mode={modeField.value}
                emoji={emojiField.value}
                hasImage={Boolean(form.watch('avatar'))}
                onChange={modeField.onChange}
                onEmojiChange={emojiField.onChange}
              />
            )}
          />
        )}
      />
      <Controller
        control={form.control}
        name="color"
        render={({ field }) => (
          <div className="mt-4 flex flex-col gap-2 border-border/50 border-t pt-3">
            <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              <span className="font-medium text-[11px] text-muted-foreground">Avatar color</span>
              <span className="text-[11px] text-muted-foreground/70">
                Tints the background, initials and mascot.
              </span>
            </div>
            <ColorPicker
              size="md"
              value={field.value ?? null}
              onChange={field.onChange}
              allowDefault
              allowCustom
              testIdPrefix="agent-color"
            />
          </div>
        )}
      />
    </>
  );
}

function AgentAvatarField({
  name,
  color,
  value,
  mode,
  emoji,
  onModeChange,
  onChange,
}: {
  name: string;
  color: string | null;
  value: string | null;
  mode: AgentAvatarMode;
  emoji: AgentAvatarEmoji;
  onModeChange: (value: AgentAvatarMode) => void;
  onChange: (value: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const pick = (file: File | undefined) => {
    if (!file) {
      return;
    }
    setUploading(true);
    avatarDataUrlFromFile(file)
      .then((dataUrl) => {
        onChange(dataUrl);
        onModeChange('image');
      })
      .catch((error: Error) => {
        toast.add({ title: 'Avatar upload failed', description: error.message });
      })
      .finally(() => {
        setUploading(false);
      });
  };
  const actionLabel = value ? 'Change avatar' : 'Upload avatar';
  const actionTitle = uploading ? 'Processing...' : actionLabel;
  const resolvedMode = mode === 'image' && !value ? 'initials' : mode;
  let statusLabel = 'No image';
  if (resolvedMode === 'emoji') {
    statusLabel = 'Mascot';
  }
  return (
    <div className="flex shrink-0 flex-col items-center gap-2 sm:w-24">
      <span className="font-medium text-xs">Avatar</span>
      <div className="relative">
        <AgentAvatar
          initials={initialsFromName(name)}
          color={color}
          src={value}
          mode={mode}
          emoji={emoji}
          size="lg"
          title={name}
          className="size-16 text-lg shadow-md ring-1 ring-border/80"
        />
        <button
          type="button"
          disabled={uploading}
          aria-label={actionLabel}
          title={actionTitle}
          onClick={() => {
            fileRef.current?.click();
          }}
          data-testid="agent-avatar-upload"
          className="absolute -right-1 -bottom-1 flex size-6 items-center justify-center rounded-full border border-border bg-background text-muted-foreground shadow-sm transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
        >
          <CameraIcon className="size-3.5" />
        </button>
      </div>
      {value ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={uploading}
          onClick={() => {
            onChange(null);
            if (mode === 'image') {
              onModeChange('initials');
            }
          }}
          data-testid="agent-avatar-remove"
        >
          Remove
        </Button>
      ) : (
        <span className="text-[10px] text-muted-foreground">{statusLabel}</span>
      )}
      <input
        ref={fileRef}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        className="hidden"
        data-testid="agent-avatar-input"
        onChange={(event) => {
          pick(event.target.files?.[0]);
          event.target.value = '';
        }}
      />
    </div>
  );
}

function AvatarModeRow({
  name,
  color,
  mode,
  emoji,
  hasImage,
  onChange,
  onEmojiChange,
}: {
  name: string;
  color: string | null;
  mode: AgentAvatarMode;
  emoji: AgentAvatarEmoji;
  hasImage: boolean;
  onChange: (mode: AgentAvatarMode) => void;
  onEmojiChange: (emoji: AgentAvatarEmoji) => void;
}) {
  const hint = avatarModeHint(mode, hasImage);
  return (
    <div className="mt-4 flex flex-col gap-2 border-border/50 border-t pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium text-[11px] text-muted-foreground">Avatar style</span>
        <ToggleGroup
          variant="outline"
          spacing={0}
          value={[mode]}
          onValueChange={(values) => {
            const next = values[0];
            if (next === 'initials' || next === 'emoji' || next === 'image') {
              onChange(next);
            }
          }}
          className="w-full sm:w-auto"
        >
          <ToggleGroupItem
            value="initials"
            className="flex-1 text-[11px] sm:flex-none"
            data-testid="agent-avatar-mode-initials"
          >
            Initials
          </ToggleGroupItem>
          <ToggleGroupItem
            value="emoji"
            className="flex-1 text-[11px] sm:flex-none"
            data-testid="agent-avatar-mode-emoji"
          >
            Mascot
          </ToggleGroupItem>
          <ToggleGroupItem
            value="image"
            className="flex-1 text-[11px] sm:flex-none"
            data-testid="agent-avatar-mode-image"
          >
            Image
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      {mode === 'emoji' ? (
        <div
          className="mt-1 grid grid-cols-4 gap-2 sm:grid-cols-8"
          data-testid="agent-avatar-emoji-options"
        >
          {AGENT_AVATAR_EMOJIS.map((variant) => {
            const selected = emoji === variant;
            return (
              <button
                key={variant}
                type="button"
                title={avatarEmojiLabel(variant)}
                aria-label={avatarEmojiLabel(variant)}
                aria-pressed={selected}
                data-testid={`agent-avatar-emoji-${variant}`}
                onClick={() => {
                  onEmojiChange(variant);
                }}
                className={
                  selected
                    ? 'flex flex-col items-center gap-1 rounded-lg border border-ring bg-muted/60 p-1.5 text-foreground ring-2 ring-ring/40'
                    : 'flex flex-col items-center gap-1 rounded-lg border border-transparent p-1.5 text-muted-foreground transition-colors hover:bg-muted/50 hover:text-foreground'
                }
              >
                <AgentAvatar
                  initials={initialsFromName(name)}
                  color={color}
                  mode="emoji"
                  emoji={variant}
                  size="lg"
                  title={avatarEmojiLabel(variant)}
                  className="size-10 text-sm"
                />
                <span className="max-w-full truncate text-[10px] leading-none">
                  {avatarEmojiLabel(variant)}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
      <p
        className="text-[11px] text-muted-foreground leading-snug"
        data-testid="agent-avatar-mode-hint"
      >
        {hint}
      </p>
    </div>
  );
}

function avatarModeHint(mode: AgentAvatarMode, hasImage: boolean): string {
  if (mode === 'emoji') {
    return 'Animated in the floating chat and thread header; shown still everywhere else.';
  }
  if (mode === 'image') {
    return hasImage
      ? 'Uploaded image is shown everywhere.'
      : 'Use the camera button to upload an image.';
  }
  return 'Uses the agent initials and avatar color.';
}

function avatarEmojiLabel(variant: AgentAvatarEmoji): string {
  switch (variant) {
    case 'cyclops':
      return 'Cyclops';
    case 'visor':
      return 'Visor';
    case 'cat':
      return 'Cat Bot';
    case 'orbit':
      return 'Orbit';
    case 'capsule':
      return 'Capsule';
    case 'sleepy':
      return 'Sleepy';
    case 'target':
      return 'Target';
    case 'bunny':
      return 'Bunny';
  }
}
