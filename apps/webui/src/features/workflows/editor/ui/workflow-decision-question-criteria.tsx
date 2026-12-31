import {
  type DecisionChoiceCriteria,
  type DecisionChoiceQuestion,
  type DecisionQuestions,
  type DecisionScoreQuestion,
  WORKFLOW_DECISION_MAX_CHOICE_OPTIONS,
  WORKFLOW_DECISION_MAX_SCORE_LEVELS,
} from '@harnesys/contracts';
import { ChevronDownIcon, ChevronUpIcon, PlusIcon, Trash2Icon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { FieldError } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  addDecisionChoiceOption,
  addDecisionScoreLevel,
  decisionOptionKeyError,
  moveDecisionScoreLevel,
  removeDecisionChoiceOption,
  removeDecisionScoreLevel,
  renameDecisionChoiceOption,
  updateDecisionChoiceCriterion,
  updateDecisionScoreLevel,
} from '../model/workflow-decision';

export function ChoiceCriteria({
  question,
  questionId,
  questions,
  testPrefix,
  onChangeQuestions,
}: {
  question: DecisionChoiceQuestion;
  questionId: string;
  questions: DecisionQuestions;
  testPrefix: string;
  onChangeQuestions: (questions: DecisionQuestions) => void;
}) {
  const entries = Object.entries(question.criteria);
  const canAdd = entries.length < WORKFLOW_DECISION_MAX_CHOICE_OPTIONS;
  const canRemove = entries.length > 1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Options ({entries.length})
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-5 px-1.5 text-[10px]"
          disabled={!canAdd}
          onClick={() => onChangeQuestions(addDecisionChoiceOption(questions, questionId))}
          data-testid={`${testPrefix}-add-option`}
        >
          <PlusIcon className="size-3" /> Add option
        </Button>
      </div>
      <div className="flex flex-col gap-1.5">
        {entries.map(([key, description], index) => (
          <ChoiceOptionRow
            key={index}
            optionKey={key}
            description={description}
            criteria={question.criteria}
            questions={questions}
            questionId={questionId}
            testPrefix={testPrefix}
            canRemove={canRemove}
            onChangeQuestions={onChangeQuestions}
          />
        ))}
      </div>
    </div>
  );
}

function ChoiceOptionRow({
  optionKey,
  description,
  criteria,
  questions,
  questionId,
  testPrefix,
  canRemove,
  onChangeQuestions,
}: {
  optionKey: string;
  description: string;
  criteria: DecisionChoiceCriteria;
  questions: DecisionQuestions;
  questionId: string;
  testPrefix: string;
  canRemove: boolean;
  onChangeQuestions: (questions: DecisionQuestions) => void;
}) {
  const [keyDraft, setKeyDraft] = useState(optionKey);
  const [keyError, setKeyError] = useState<string | null>(null);
  const lastKeyRef = useRef(optionKey);
  const lastEmittedKeyRef = useRef(optionKey);

  useEffect(() => {
    if (optionKey === lastKeyRef.current) {
      return;
    }
    lastKeyRef.current = optionKey;
    if (optionKey === lastEmittedKeyRef.current) {
      return;
    }
    setKeyDraft(optionKey);
    setKeyError(null);
  }, [optionKey]);

  const changeKey = (next: string) => {
    setKeyDraft(next);
    const validation = decisionOptionKeyError(next, criteria, optionKey);
    if (validation !== null) {
      setKeyError(validation);
      return;
    }
    const result = renameDecisionChoiceOption(questions, questionId, optionKey, next);
    if (!result.ok) {
      setKeyError(result.error);
      return;
    }
    setKeyError(null);
    if (next !== optionKey) {
      lastEmittedKeyRef.current = next;
      onChangeQuestions(result.questions);
    }
  };
  const optionTestPrefix = `${testPrefix}-option-${optionKey}`;
  return (
    <div className="flex flex-col gap-1 rounded-[5px] border border-border/60 p-1.5">
      <div className="flex items-center gap-1">
        <Input
          id={`${optionTestPrefix}-key`}
          aria-label="Option key"
          value={keyDraft}
          className="h-6 w-28 font-mono text-[11px]"
          placeholder="optionKey"
          onChange={(event) => changeKey(event.target.value)}
          data-testid={`${optionTestPrefix}-key`}
        />
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="text-muted-foreground hover:text-destructive"
          aria-label={`Remove option ${optionKey}`}
          title={canRemove ? 'Remove option' : 'At least one option is required'}
          disabled={!canRemove}
          onClick={() =>
            onChangeQuestions(removeDecisionChoiceOption(questions, questionId, optionKey))
          }
          data-testid={`${optionTestPrefix}-remove`}
        >
          <Trash2Icon />
        </Button>
      </div>
      <Input
        id={`${optionTestPrefix}-description`}
        aria-label="Option description"
        value={description}
        className="h-7 text-xs"
        placeholder="Description shown to the decision model"
        onChange={(event) =>
          onChangeQuestions(
            updateDecisionChoiceCriterion(questions, questionId, optionKey, event.target.value),
          )
        }
        data-testid={`${optionTestPrefix}-description`}
      />
      {keyError === null ? null : (
        <FieldError className="text-[10px]" data-testid={`${optionTestPrefix}-key-error`}>
          {keyError}
        </FieldError>
      )}
    </div>
  );
}

export function ScoreCriteria({
  question,
  questionId,
  questions,
  testPrefix,
  onChangeQuestions,
}: {
  question: DecisionScoreQuestion;
  questionId: string;
  questions: DecisionQuestions;
  testPrefix: string;
  onChangeQuestions: (questions: DecisionQuestions) => void;
}) {
  const levels = question.criteria;
  const canAdd = levels.length < WORKFLOW_DECISION_MAX_SCORE_LEVELS;
  const canRemove = levels.length > 1;
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
          Levels ({levels.length})
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-5 px-1.5 text-[10px]"
          disabled={!canAdd}
          onClick={() => onChangeQuestions(addDecisionScoreLevel(questions, questionId))}
          data-testid={`${testPrefix}-add-level`}
        >
          <PlusIcon className="size-3" /> Add level
        </Button>
      </div>
      <div className="flex flex-col gap-1">
        {levels.map((level, index) => (
          <div key={index} className="flex items-center gap-1">
            <span className="w-4 shrink-0 text-right font-mono text-[10px] text-muted-foreground">
              {index + 1}
            </span>
            <Input
              aria-label={`Level ${index + 1}`}
              value={level}
              className="h-7 text-xs"
              placeholder="Level description"
              onChange={(event) =>
                onChangeQuestions(
                  updateDecisionScoreLevel(questions, questionId, index, event.target.value),
                )
              }
              data-testid={`${testPrefix}-level-${index}`}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move level ${index + 1} up`}
              disabled={index === 0}
              onClick={() =>
                onChangeQuestions(moveDecisionScoreLevel(questions, questionId, index, -1))
              }
              data-testid={`${testPrefix}-level-${index}-up`}
            >
              <ChevronUpIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`Move level ${index + 1} down`}
              disabled={index === levels.length - 1}
              onClick={() =>
                onChangeQuestions(moveDecisionScoreLevel(questions, questionId, index, 1))
              }
              data-testid={`${testPrefix}-level-${index}-down`}
            >
              <ChevronDownIcon />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="text-muted-foreground hover:text-destructive"
              aria-label={`Remove level ${index + 1}`}
              title={canRemove ? 'Remove level' : 'At least one level is required'}
              disabled={!canRemove}
              onClick={() =>
                onChangeQuestions(removeDecisionScoreLevel(questions, questionId, index))
              }
              data-testid={`${testPrefix}-level-${index}-remove`}
            >
              <Trash2Icon />
            </Button>
          </div>
        ))}
      </div>
    </div>
  );
}
