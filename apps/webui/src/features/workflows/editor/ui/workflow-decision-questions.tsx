import {
  type DecisionBooleanQuestion,
  type DecisionNode,
  type DecisionQuestion,
  type DecisionQuestions,
  WORKFLOW_DECISION_MAX_QUESTIONS,
} from '@harnesys/contracts';
import { PlusIcon, Trash2Icon, XIcon } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/shared/ui/button';
import { Field, FieldError } from '@/shared/ui/field';
import { Input } from '@/shared/ui/input';
import {
  addDecisionQuestion,
  changeDecisionQuestionType,
  DECISION_QUESTION_TYPES,
  type DecisionQuestionType,
  decisionQuestionIdError,
  removeDecisionQuestion,
  renameDecisionQuestion,
  updateDecisionBooleanCriterion,
  updateDecisionQuestionInstructions,
} from '../model/workflow-decision';
import { ChoiceCriteria, ScoreCriteria } from './workflow-decision-question-criteria';
import {
  InspectorField,
  SelectInspectorField,
  TextInspectorField,
} from './workflow-inspector-fields';

const QUESTION_TYPE_LABELS: Record<DecisionQuestionType, string> = {
  boolean: 'Boolean',
  choice: 'Choice',
  score: 'Score',
  box: 'Box',
};

export function DecisionQuestionsField({
  node,
  onChange,
}: {
  node: DecisionNode;
  onChange: (node: DecisionNode) => void;
}) {
  const entries = Object.entries(node.questions);
  const canAdd = entries.length < WORKFLOW_DECISION_MAX_QUESTIONS;
  const canRemove = entries.length > 1;
  const setQuestions = (questions: DecisionQuestions) => onChange({ ...node, questions });
  return (
    <Field className="gap-1.5">
      <div className="flex items-center justify-between gap-1">
        <span className="flex items-baseline gap-1.5">
          <span className="font-medium text-[11px]">Questions</span>
          <span
            className="font-mono text-[10px] text-muted-foreground"
            data-testid="wf-node-decision-questions-count"
          >
            {entries.length}/{WORKFLOW_DECISION_MAX_QUESTIONS}
          </span>
        </span>
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="h-5 px-1.5 text-[10px]"
          disabled={!canAdd}
          onClick={() => setQuestions(addDecisionQuestion(node.questions))}
          data-testid="wf-node-decision-add-question"
        >
          <PlusIcon className="size-3" /> Add
        </Button>
      </div>
      <div className="flex flex-col gap-2" data-testid="wf-node-decision-questions">
        {entries.map(([id, question], index) => (
          <DecisionQuestionCard
            key={index}
            questionId={id}
            question={question}
            questions={node.questions}
            canRemove={canRemove}
            onChangeQuestions={setQuestions}
          />
        ))}
      </div>
    </Field>
  );
}

function DecisionQuestionCard({
  questionId,
  question,
  questions,
  canRemove,
  onChangeQuestions,
}: {
  questionId: string;
  question: DecisionQuestion;
  questions: DecisionQuestions;
  canRemove: boolean;
  onChangeQuestions: (questions: DecisionQuestions) => void;
}) {
  const [idDraft, setIdDraft] = useState(questionId);
  const [idError, setIdError] = useState<string | null>(null);
  const lastIdRef = useRef(questionId);
  const lastEmittedIdRef = useRef(questionId);

  useEffect(() => {
    if (questionId === lastIdRef.current) {
      return;
    }
    lastIdRef.current = questionId;
    if (questionId === lastEmittedIdRef.current) {
      return;
    }
    setIdDraft(questionId);
    setIdError(null);
  }, [questionId]);

  const changeId = (next: string) => {
    setIdDraft(next);
    const validation = decisionQuestionIdError(next, questions, questionId);
    if (validation !== null) {
      setIdError(validation);
      return;
    }
    const result = renameDecisionQuestion(questions, questionId, next);
    if (!result.ok) {
      setIdError(result.error);
      return;
    }
    setIdError(null);
    if (next !== questionId) {
      lastEmittedIdRef.current = next;
      onChangeQuestions(result.questions);
    }
  };
  const testPrefix = `wf-node-decision-question-${questionId}`;
  return (
    <div
      className="flex flex-col gap-2 rounded-md border border-border/70 p-2"
      data-testid={testPrefix}
    >
      <div className="flex items-start gap-1.5">
        <div className="min-w-0 flex-1">
          <InspectorField label="Question id" htmlFor={`${testPrefix}-id`}>
            <Input
              id={`${testPrefix}-id`}
              value={idDraft}
              className="h-7 font-mono text-xs"
              placeholder="classification"
              onChange={(event) => changeId(event.target.value)}
              data-testid={`${testPrefix}-id`}
            />
          </InspectorField>
          {idError === null ? null : (
            <FieldError className="mt-1 text-[10px]" data-testid={`${testPrefix}-id-error`}>
              {idError}
            </FieldError>
          )}
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          className="mt-4 text-muted-foreground hover:text-destructive"
          aria-label={`Remove question ${questionId}`}
          title={canRemove ? 'Remove question' : 'At least one question is required'}
          disabled={!canRemove}
          onClick={() => onChangeQuestions(removeDecisionQuestion(questions, questionId))}
          data-testid={`${testPrefix}-remove`}
        >
          <Trash2Icon />
        </Button>
      </div>
      <SelectInspectorField
        id={`${testPrefix}-type`}
        label="Type"
        value={question.type}
        items={DECISION_QUESTION_TYPES.map((type) => ({
          value: type,
          label: QUESTION_TYPE_LABELS[type],
        }))}
        onChange={(value) =>
          onChangeQuestions(
            changeDecisionQuestionType(questions, questionId, value as DecisionQuestionType),
          )
        }
      />
      <TextInspectorField
        id={`${testPrefix}-instructions`}
        label="Instructions"
        value={question.instructions}
        multiline
        rows={2}
        placeholder="What the decision model should decide"
        description="{{ ... }} templates are allowed."
        onChange={(value) =>
          onChangeQuestions(updateDecisionQuestionInstructions(questions, questionId, value))
        }
      />
      {question.type === 'boolean' ? (
        <BooleanCriteria
          question={question}
          testPrefix={testPrefix}
          onChange={(key, value) =>
            onChangeQuestions(updateDecisionBooleanCriterion(questions, questionId, key, value))
          }
        />
      ) : null}
      {question.type === 'choice' ? (
        <ChoiceCriteria
          question={question}
          questionId={questionId}
          questions={questions}
          testPrefix={testPrefix}
          onChangeQuestions={onChangeQuestions}
        />
      ) : null}
      {question.type === 'score' ? (
        <ScoreCriteria
          question={question}
          questionId={questionId}
          questions={questions}
          testPrefix={testPrefix}
          onChangeQuestions={onChangeQuestions}
        />
      ) : null}
      {question.type === 'box' ? (
        <p className="text-[10px] text-muted-foreground leading-snug">
          Box questions have no criteria. Add exactly one image below.
        </p>
      ) : null}
    </div>
  );
}

function BooleanCriteria({
  question,
  testPrefix,
  onChange,
}: {
  question: DecisionBooleanQuestion;
  testPrefix: string;
  onChange: (key: 'true' | 'false', value: string) => void;
}) {
  const criteria = question.criteria ?? {};
  return (
    <InspectorField
      label="Criteria (optional)"
      description="Describe what true and false mean. Clearing both removes criteria."
    >
      <div className="flex flex-col gap-1.5">
        {(['true', 'false'] as const).map((key) => (
          <div key={key} className="flex items-center gap-1">
            <span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">{key}</span>
            <Input
              id={`${testPrefix}-criteria-${key}`}
              value={criteria[key] ?? ''}
              className="h-7 text-xs"
              placeholder={key === 'true' ? 'When true…' : 'When false…'}
              onChange={(event) => onChange(key, event.target.value)}
              data-testid={`${testPrefix}-criteria-${key}`}
            />
            {criteria[key] ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label={`Clear ${key} description`}
                onClick={() => onChange(key, '')}
                data-testid={`${testPrefix}-clear-${key}`}
              >
                <XIcon />
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </InspectorField>
  );
}
