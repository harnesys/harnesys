import { type DecisionNode, WORKFLOW_DECISION_MAX_IMAGES } from '@harnesys/contracts';
import { PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@/shared/ui/field';
import { Textarea } from '@/shared/ui/textarea';
import {
  addDecisionImage,
  decisionHasBoxQuestion,
  decisionImageError,
  removeDecisionImage,
  updateDecisionImageAt,
} from '../model/workflow-decision';

export function DecisionImagesField({
  node,
  onChange,
}: {
  node: DecisionNode;
  onChange: (node: DecisionNode) => void;
}) {
  const images = node.images ?? [];
  const hasBox = decisionHasBoxQuestion(node.questions);
  const canAdd = images.length < WORKFLOW_DECISION_MAX_IMAGES;
  const boxError =
    hasBox && images.length !== 1 ? `Box requires exactly one image (got ${images.length}).` : null;
  const setImages = (next: string[]) => {
    const { images: _images, ...rest } = node;
    onChange(next.length === 0 ? rest : { ...rest, images: next });
  };
  return (
    <Field className="gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <FieldLabel htmlFor="wf-node-decision-add-image" className="text-[11px]">
          Images
        </FieldLabel>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-5 px-1.5 text-[10px]"
          disabled={!canAdd}
          onClick={() => setImages(addDecisionImage(images))}
          data-testid="wf-node-decision-add-image"
        >
          <PlusIcon className="size-3" /> Add image
        </Button>
      </div>
      <div className="flex flex-col gap-1.5" data-testid="wf-node-decision-images">
        {images.length === 0 ? (
          <p className="text-[10px] text-muted-foreground leading-snug">
            No images. Add a base64 PNG/JPEG data URL or a {'{{ ... }}'} template.
          </p>
        ) : null}
        {images.map((image, index) => (
          <DecisionImageRow
            key={index}
            index={index}
            image={image}
            onChange={(value) => setImages(updateDecisionImageAt(images, index, value))}
            onRemove={() => setImages(removeDecisionImage(images, index))}
          />
        ))}
      </div>
      <FieldDescription className="text-[10px]">
        Base64 image/png or image/jpeg data URL, or a template that renders to one.
      </FieldDescription>
      {boxError === null ? null : (
        <FieldError className="text-[10px]" data-testid="wf-node-decision-images-box-error">
          {boxError}
        </FieldError>
      )}
    </Field>
  );
}

function DecisionImageRow({
  index,
  image,
  onChange,
  onRemove,
}: {
  index: number;
  image: string;
  onChange: (value: string) => void;
  onRemove: () => void;
}) {
  const [draft, setDraft] = useState(image);
  const [error, setError] = useState<string | null>(() => decisionImageError(image));
  const lastValueRef = useRef(image);
  const lastEmittedRef = useRef(image);

  useEffect(() => {
    if (image === lastValueRef.current) {
      return;
    }
    lastValueRef.current = image;
    if (image === lastEmittedRef.current) {
      return;
    }
    setDraft(image);
    setError(decisionImageError(image));
  }, [image]);

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-start gap-1">
        <Textarea
          id={`wf-node-decision-image-${index}`}
          aria-label={`Image ${index + 1}`}
          rows={2}
          value={draft}
          className="font-mono text-[10px]"
          placeholder="data:image/png;base64,… or {{ inputs.image }}"
          onChange={(event) => {
            const next = event.target.value;
            setDraft(next);
            const validation = decisionImageError(next);
            if (validation !== null) {
              setError(validation);
              return;
            }
            setError(null);
            lastEmittedRef.current = next;
            onChange(next);
          }}
          data-testid={`wf-node-decision-image-${index}`}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-destructive"
          aria-label={`Remove image ${index + 1}`}
          onClick={onRemove}
          data-testid={`wf-node-decision-image-${index}-remove`}
        >
          <Trash2Icon />
        </Button>
      </div>
      {error === null ? null : (
        <FieldError className="text-[10px]" data-testid={`wf-node-decision-image-${index}-error`}>
          {error}
        </FieldError>
      )}
    </div>
  );
}
