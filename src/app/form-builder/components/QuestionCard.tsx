'use client';

import { Dispatch, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  Circle,
  Copy,
  CornerDownRight,
  GitBranch,
  Keyboard,
  Square,
  Trash2,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { cn } from '@/lib/utils';
import {
  allowedTrigger,
  cloneQuestion,
  conditionSummary,
  followUpsOf,
  isOtherOption,
  newFollowUp,
  OTHER_OPTION_TEXT,
  questionById,
  questionLabels,
} from '../lib/model';
import type { Action } from '../lib/reducer';
import { CHOICE_TYPES, FormState, Question, QuestionType } from '../lib/types';
import { FieldLabel, PairedInput } from './fields';
import { StudentQuestion } from './StudentQuestion';

const QUESTION_TYPES: { value: QuestionType; label: string }[] = [
  { value: 'single-choice', label: 'Single choice' },
  { value: 'single-choice-other', label: 'Single choice + Other' },
  { value: 'multi-choice', label: 'Multiple choice' },
  { value: 'subjective', label: 'Free text' },
  { value: 'matrix-rating', label: 'Rating grid' },
];

// Option/row inputs look like plain text until hovered or focused, so the open editor reads
// like the question itself rather than a wall of boxes.
const QUIET_INPUT =
  'border-transparent bg-muted/40 shadow-none hover:border-border focus-visible:border-input';

interface Props {
  state: FormState;
  q: Question;
  /** The label students see ("2", "2a", "2a.1"), from questionLabels. */
  label: string;
  dispatch: Dispatch<Action>;
  /** Only the active question shows the editor; every other one renders as the student sees it. */
  active: boolean;
  onActivate: () => void;
  /** Open another question for editing (a new follow-up or a duplicate). */
  openQuestion: (qid: string) => void;
  /** Display-only nesting under the trigger (see model `nestingDepths`). */
  nested: boolean;
  /** What is missing in this question, shown after a "Save" that found problems. */
  problems?: string[];
}

/** The card's missing-data messages, in red, under the question. */
function ProblemList({ problems }: { problems: string[] }) {
  if (problems.length === 0) return null;
  return (
    <ul className='mt-3 flex flex-col gap-1 text-sm font-medium text-destructive'>
      {problems.map((p) => (
        <li key={p} className='flex items-start gap-1.5'>
          <AlertCircle className='mt-0.5 h-4 w-4 shrink-0' /> {p}
        </li>
      ))}
    </ul>
  );
}

export function QuestionCard({
  state,
  q,
  label,
  dispatch,
  active,
  onActivate,
  openQuestion,
  nested,
  problems = [],
}: Props) {
  const hi = state.langs.hi;
  const isChoice = CHOICE_TYPES.includes(q.type);
  const ref = useRef<HTMLDivElement>(null);

  // Opening a card above the viewport (or adding one at the bottom) can push the editor
  // off-screen as the layout changes height; bring it back into view.
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [active]);

  if (!active) {
    return (
      <CollapsedQuestion
        state={state}
        q={q}
        label={label}
        nested={nested}
        onActivate={onActivate}
        problems={problems}
      />
    );
  }

  const trigger = allowedTrigger(state, q.id);

  function addCondition() {
    if (!trigger) return;
    dispatch({ type: 'cond-toggle', qid: q.id, value: true });
    // A follow-up hangs off the question right above it (decision D26).
    if (q.cond.src !== trigger.id) dispatch({ type: 'cond-src', qid: q.id, src: trigger.id });
  }

  function addFollowUp() {
    // Goes after this question's existing follow-ups; it opens with "Show only if <this> is …"
    // so the author picks the revealing option(s) right away.
    const fu = newFollowUp(q);
    dispatch({ type: 'add-follow-up', qid: q.id, question: fu });
    openQuestion(fu.id);
  }

  function duplicate() {
    const copy = cloneQuestion(q);
    dispatch({ type: 'dup-question', qid: q.id, question: copy });
    openQuestion(copy.id);
  }

  return (
    <div
      ref={ref}
      className={cn(
        'mb-4 rounded-lg border border-border border-l-4 border-l-primary bg-background shadow-md',
        problems.length > 0 && 'border-destructive'
      )}
    >
      <div className='p-5'>
        <ProblemList problems={problems} />
        {q.importType && (
          // Imported from a CSV with a type the builder doesn't have (decision D30).
          <Button
            type='button'
            variant='outline'
            size='sm'
            className='mb-3 mt-2'
            onClick={() => dispatch({ type: 'keep-imported-type', qid: q.id })}
          >
            Keep as subjective
          </Button>
        )}
        {/* question text + answer type on one line */}
        <div className='flex flex-col gap-3 sm:flex-row sm:items-start'>
          <span className='mt-2 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-primary px-1.5 font-mono text-xs font-bold text-primary-foreground'>
            {label}
          </span>
          <PairedInput
            className='flex-1'
            inputClassName='text-base font-medium'
            text={q.text}
            hiEnabled={hi}
            onChange={(lang, value) => dispatch({ type: 'set-qtext', qid: q.id, lang, value })}
            enPlaceholder='Question'
            hiPlaceholder='प्रश्न (Hindi)'
          />
          <Select
            value={q.type}
            onValueChange={(value) =>
              dispatch({ type: 'set-qtype', qid: q.id, value: value as QuestionType })
            }
          >
            <SelectTrigger className='sm:w-44' aria-label='Answer type'>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {QUESTION_TYPES.map((t) => (
                <SelectItem key={t.value} value={t.value}>
                  {t.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {q.cond.on && <ConditionSentence state={state} q={q} dispatch={dispatch} />}

        {isChoice && <OptionsEditor q={q} hi={hi} dispatch={dispatch} />}
        {q.type === 'matrix-rating' && <MatrixEditor q={q} hi={hi} dispatch={dispatch} />}
        {q.type === 'subjective' && (
          <p className='mt-4 flex items-center gap-2 text-sm italic text-muted-foreground'>
            <Keyboard className='h-4 w-4' /> Student types a free-text answer.
          </p>
        )}
      </div>

      {/* settings bar */}
      <div className='flex flex-wrap items-center justify-between gap-2 border-t border-border px-5 py-2'>
        <div className='flex flex-wrap items-center gap-1'>
          {!q.cond.on && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='text-muted-foreground'
              disabled={!trigger}
              title={
                trigger
                  ? 'Show this question only for certain answers to the question above'
                  : 'Needs a single/multiple-choice question right above this one'
              }
              onClick={addCondition}
            >
              <GitBranch className='mr-1.5 h-4 w-4' /> Show only if…
            </Button>
          )}
          {/* One level of follow-ups only (decision D24). */}
          {isChoice && !q.cond.on && (
            <Button
              type='button'
              variant='ghost'
              size='sm'
              className='text-muted-foreground'
              title='Add a question below that is shown only for certain answers to this one'
              onClick={addFollowUp}
            >
              <CornerDownRight className='mr-1.5 h-4 w-4' /> Add follow-up question
            </Button>
          )}
        </div>
        <div className='flex items-center gap-1'>
          <label
            className='flex cursor-pointer items-center gap-2 pr-2'
            title={
              q.cond.on
                ? 'Conditional: only required while the question is shown'
                : 'Student must answer this question before submitting'
            }
          >
            <span className='text-sm text-foreground'>Required</span>
            <Switch
              checked={q.required}
              onCheckedChange={(v) => dispatch({ type: 'set-required', qid: q.id, value: v })}
            />
          </label>
          <span className='mx-1 h-6 w-px bg-border' aria-hidden />
          <Button
            type='button'
            variant='ghost'
            size='icon'
            className='h-8 w-8 text-muted-foreground'
            title='Duplicate question'
            onClick={duplicate}
          >
            <Copy className='h-4 w-4' />
          </Button>
          <DeleteQuestionButton state={state} q={q} label={label} dispatch={dispatch} />
        </div>
      </div>
    </div>
  );
}

/** Removes the question; asks first if it has follow-ups, since they are deleted with it. */
function DeleteQuestionButton({
  state,
  q,
  label,
  dispatch,
}: {
  state: FormState;
  q: Question;
  label: string;
  dispatch: Dispatch<Action>;
}) {
  const [confirming, setConfirming] = useState(false);
  const followUps = followUpsOf(state, q.id);
  const remove = () => dispatch({ type: 'del-question', qid: q.id });
  const labels = questionLabels(state);
  const names = followUps.map((f) => `Q.${labels[f.id]}`);
  const named =
    names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];

  return (
    <>
      <Button
        type='button'
        variant='ghost'
        size='icon'
        className='h-8 w-8 text-muted-foreground hover:text-destructive'
        title='Remove question'
        onClick={() => (followUps.length > 0 ? setConfirming(true) : remove())}
      >
        <Trash2 className='h-4 w-4' />
      </Button>
      <Dialog open={confirming} onOpenChange={setConfirming}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete Q.{label} and its follow-ups?</DialogTitle>
            <DialogDescription>
              {named} {names.length > 1 ? 'are' : 'is'} shown only for answers to Q.{label}, so{' '}
              {names.length > 1 ? 'they are' : 'it is'} deleted with it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant='outline' onClick={() => setConfirming(false)}>
              Cancel
            </Button>
            <Button variant='destructive' onClick={remove}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Read-only student view of a question; clicking (or Enter/Space) opens it for editing. */
function CollapsedQuestion({
  state,
  q,
  label,
  nested,
  onActivate,
  problems,
}: {
  state: FormState;
  q: Question;
  label: string;
  nested: boolean;
  onActivate: () => void;
  problems: string[];
}) {
  const summary = conditionSummary(state, q, { nested });
  return (
    <div
      role='button'
      tabIndex={0}
      aria-label={`Edit question ${label}`}
      title='Click to edit'
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onActivate();
        }
      }}
      className={cn(
        'mb-4 cursor-pointer rounded-lg border border-border bg-background p-5 transition-colors hover:border-primary/50 hover:bg-muted/30 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
        problems.length > 0 && 'border-2 border-destructive hover:border-destructive'
      )}
    >
      <div className='mb-3 flex flex-wrap items-center gap-2'>
        <span className='inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-muted px-1.5 font-mono text-xs font-bold text-muted-foreground'>
          {label}
        </span>
        {summary && (
          <span className='inline-flex items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[11px] font-semibold text-accent-foreground'>
            <CornerDownRight className='h-3 w-3' /> {summary}
          </span>
        )}
        {q.cond.on && !summary && (
          <span className='rounded-full bg-destructive/10 px-2 py-0.5 text-[11px] font-semibold text-destructive'>
            Condition incomplete
          </span>
        )}
      </div>
      <StudentQuestion q={q} lang='en' />
      <ProblemList problems={problems} />
    </div>
  );
}

/** `Show only if [question ▾] is (opt) (opt) …  ✕` — the whole condition on one line. */
function ConditionSentence({
  state,
  q,
  dispatch,
}: {
  state: FormState;
  q: Question;
  dispatch: Dispatch<Action>;
}) {
  // No choice of trigger: it is the question right above (decision D26). If edits moved it
  // since (e.g. a question between them lost its condition), it is still named; Save explains.
  const src = questionById(state, q.cond.src);
  const srcText = src ? src.text.en || '(untitled question)' : '';

  return (
    <div className='mt-3 flex flex-wrap items-center gap-2 rounded-md bg-accent/60 px-3 py-2 text-sm text-accent-foreground'>
      <GitBranch className='h-4 w-4 shrink-0' />
      <span className='font-medium'>Show only if</span>
      {src ? (
        <span className='max-w-[260px] truncate rounded-md bg-background px-2 py-1' title={srcText}>
          Q.{questionLabels(state)[src.id]} {srcText}
        </span>
      ) : (
        <span className='text-destructive'>
          — needs a single/multiple-choice question right above it.
        </span>
      )}
      {src && (
        <>
          <span className='font-medium'>is</span>
          {src.options.map((o, i) => {
            const on = q.cond.opts.includes(o.id);
            return (
              <button
                key={o.id}
                type='button'
                aria-pressed={on}
                onClick={() => dispatch({ type: 'cond-opt', qid: q.id, oid: o.id, checked: !on })}
                className={cn(
                  'rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors',
                  on
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted'
                )}
              >
                {o.text.en || `Option ${i + 1}`}
              </button>
            );
          })}
          {q.cond.opts.length === 0 && (
            <span className='text-xs text-destructive'>pick at least one option</span>
          )}
        </>
      )}
      <Button
        type='button'
        variant='ghost'
        size='icon'
        className='ml-auto h-7 w-7'
        title='Remove condition (always show this question)'
        onClick={() => dispatch({ type: 'cond-toggle', qid: q.id, value: false })}
      >
        <X className='h-4 w-4' />
      </Button>
    </div>
  );
}

function OptionsEditor({
  q,
  hi,
  dispatch,
}: {
  q: Question;
  hi: boolean;
  dispatch: Dispatch<Action>;
}) {
  const Glyph = q.type === 'multi-choice' ? Square : Circle;

  return (
    <div className='mt-4 flex flex-col gap-2'>
      {q.options.map((opt) => {
        const isOther = isOtherOption(q, opt.id);
        return (
          <div key={opt.id} className='flex items-start gap-2'>
            <Glyph className='mt-3 h-4 w-4 shrink-0 text-muted-foreground' />
            {isOther ? (
              // Fixed label (same as the sheet flow); the student gets a text box under it.
              <div className='flex-1 px-3 py-2 text-sm'>
                <span className='font-medium'>
                  {OTHER_OPTION_TEXT.en}
                  {hi && <span className='text-muted-foreground'> / {OTHER_OPTION_TEXT.hi}</span>}
                </span>
                <span className='ml-2 text-xs italic text-muted-foreground'>
                  student types their answer
                </span>
              </div>
            ) : (
              <PairedInput
                className='flex-1'
                inputClassName={QUIET_INPUT}
                text={opt.text}
                hiEnabled={hi}
                onChange={(lang, value) =>
                  dispatch({ type: 'set-option', qid: q.id, oid: opt.id, lang, value })
                }
                enPlaceholder='Option'
                hiPlaceholder='विकल्प (Hindi)'
              />
            )}
            {isOther ? (
              // Same footprint as the remove button, so the rows stay aligned.
              <span className='h-8 w-8 shrink-0' aria-hidden />
            ) : (
              <Button
                type='button'
                variant='ghost'
                size='icon'
                className='mt-0.5 h-8 w-8 shrink-0 text-muted-foreground hover:text-destructive'
                title='Remove option'
                onClick={() => dispatch({ type: 'del-option', qid: q.id, oid: opt.id })}
              >
                <X className='h-4 w-4' />
              </Button>
            )}
          </div>
        );
      })}
      <div className='pl-6 text-sm'>
        <Button
          type='button'
          variant='link'
          className='h-auto p-0 text-sm'
          onClick={() => dispatch({ type: 'add-option', qid: q.id })}
        >
          Add option
        </Button>
      </div>
    </div>
  );
}

function MatrixEditor({
  q,
  hi,
  dispatch,
}: {
  q: Question;
  hi: boolean;
  dispatch: Dispatch<Action>;
}) {
  return (
    <div className='mt-4'>
      <FieldLabel>Rows to rate</FieldLabel>
      <div className='flex flex-col gap-2'>
        {q.rows.map((row) => (
          <div key={row.id} className='flex items-start gap-2'>
            <PairedInput
              className='flex-1'
              inputClassName={QUIET_INPUT}
              text={row.text}
              hiEnabled={hi}
              onChange={(lang, value) =>
                dispatch({ type: 'set-row', qid: q.id, rid: row.id, lang, value })
              }
              enPlaceholder='Row item'
              hiPlaceholder='पंक्ति (Hindi)'
            />
            <Button
              type='button'
              variant='ghost'
              size='icon'
              className='mt-0.5 h-8 w-8 text-muted-foreground hover:text-destructive'
              title='Remove row'
              onClick={() => dispatch({ type: 'del-row', qid: q.id, rid: row.id })}
            >
              <X className='h-4 w-4' />
            </Button>
          </div>
        ))}
      </div>
      <Button
        type='button'
        variant='link'
        className='mt-2 h-auto p-0 text-sm'
        onClick={() => dispatch({ type: 'add-row', qid: q.id })}
      >
        Add row
      </Button>
      <div className={cn('mt-4 grid grid-cols-1 gap-2', hi && 'sm:grid-cols-2')}>
        <div>
          <FieldLabel>Rating scale (comma-separated)</FieldLabel>
          <Input
            value={q.scale.en}
            onChange={(e) =>
              dispatch({ type: 'set-scale', qid: q.id, lang: 'en', value: e.target.value })
            }
          />
        </div>
        {hi && (
          <div>
            <FieldLabel>Rating scale (Hindi)</FieldLabel>
            <Input
              value={q.scale.hi}
              onChange={(e) =>
                dispatch({ type: 'set-scale', qid: q.id, lang: 'hi', value: e.target.value })
              }
            />
          </div>
        )}
      </div>
    </div>
  );
}
