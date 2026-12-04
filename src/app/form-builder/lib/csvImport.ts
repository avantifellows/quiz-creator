/*
 * Import a form from a CSV in the format "Download CSV" writes (csv.ts, decisions D29 / D30).
 *
 * The column names must match exactly (any order; the two Hindi columns optional, as a pair),
 * otherwise nothing is imported. Once they match, every row is imported as written: problems
 * in the data are left for the builder's Save checks (formProblems), which show them as soon as
 * the imported form opens. Two problems the builder can't show by itself are noted on the
 * question (`importType`, `importCond`, builder-only): a Question Type the builder doesn't have
 * (imported as subjective) and a Show if Question / Show if Option that can't be followed.
 * These notes are never stored, so the builder doesn't save the form, not even as a draft,
 * until they are resolved (otherwise a draft could be stored as complete, i.e. ready).
 */

import Papa from 'papaparse';
import { HINDI_COLUMNS, sheetColumns } from './csv';
import {
  OTHER_OPTION_TEXT,
  newFollowUp,
  newOption,
  newQuestion,
  newSection,
  questionLabels,
} from './model';
import { CHOICE_TYPES, FormState, Option, Question, QuestionType, Section } from './types';

const QUESTION_TYPES: QuestionType[] = [
  'single-choice',
  'single-choice-other',
  'multi-choice',
  'subjective',
  'matrix-rating',
];

/** What each column holds — shown in the import dialog (D30 1b). */
export const COLUMN_GUIDE: { column: string; help: string }[] = [
  {
    column: 'Theme',
    help: 'Section name. Rows with the same Theme next to each other form a section.',
  },
  { column: 'Key', help: 'A short name for the question (e.g. 1, 1a), used by Show if Question.' },
  { column: 'Question', help: 'The question text (English).' },
  {
    column: 'Question Type',
    help: 'single-choice, single-choice-other, multi-choice, subjective or matrix-rating.',
  },
  {
    column: 'Options',
    help: 'One option per line. single-choice-other: the real options only ("Other" is added). matrix-rating: RATING_SCALE: then one label per line, then SUBJECTS: then one row per line.',
  },
  { column: 'Mandatory', help: 'Yes or No (empty means Yes).' },
  {
    column: 'Show if Question',
    help: 'For a follow-up: the Key of the question it depends on (the question right above it).',
  },
  {
    column: 'Show if Option',
    help: 'For a follow-up: the option text(s) of that question that show it, separated by commas (or one per line, if an option itself has a comma).',
  },
  {
    column: 'Question (Hindi), Options (Hindi)',
    help: 'Optional, both or neither: the Hindi text, laid out like the English columns.',
  },
];

export type CsvImportResult = { ok: true; state: FormState } | { ok: false; errors: string[] };

/**
 * A cell's lines, trimmed, blank lines KEPT: line N is option N in both languages, so an
 * option without Hindi (an empty line in the Hindi cell) doesn't shift the ones after it.
 */
const lines = (cell: string): string[] => cell.split(/\r?\n/).map((line) => line.trim());

/**
 * Pair English and Hindi lines by position. A missing English side stays empty, so Save shows
 * it; a missing Hindi side stays empty too (Hindi is optional, so Save doesn't flag it).
 * A line blank in both languages is a stray empty line, not an option, and is dropped.
 */
const pairLines = (en: string[], hi: string[]): Option[] =>
  Array.from({ length: Math.max(en.length, hi.length) }, (_, i) => [en[i] ?? '', hi[i] ?? ''])
    .filter(([enText, hiText]) => enText || hiText)
    .map(([enText, hiText]) => newOption(enText, hiText));

/**
 * A matrix-rating Options cell: RATING_SCALE: labels, then SUBJECTS: rows (blank rows kept).
 * Once SUBJECTS: has started, every line is a row, so a row named e.g. "Subjects" isn't taken
 * for the heading (which would lose it and shift the Hindi rows after it).
 */
function matrixCell(cell: string): { scale: string[]; rows: string[] } {
  const scale: string[] = [];
  const rows: string[] = [];
  let block: string[] | null = null;
  for (const line of lines(cell)) {
    const heading = line.replace(/:$/, '').trim().toUpperCase();
    if (block !== rows && heading === 'RATING_SCALE') block = scale;
    else if (block !== rows && heading === 'SUBJECTS') block = rows;
    else if (block === rows || line) block?.push(line);
  }
  return { scale, rows };
}

/**
 * The question a row describes (condition still to be resolved). `cell` is trimmed; `rawCell`
 * isn't, for the Options cells, whose leading empty line is an option without that language.
 */
function rowQuestion(
  cell: (column: string) => string,
  rawCell: (column: string) => string
): Question {
  const rawType = cell('Question Type');
  const known = QUESTION_TYPES.find((t) => t === rawType.toLowerCase());
  const q = newQuestion(known ?? 'subjective');
  if (!known)
    q.importType = {
      type: rawType,
      options: rawCell('Options'),
      optionsHi: rawCell(HINDI_COLUMNS[1]),
    };
  q.text = { en: cell('Question'), hi: cell(HINDI_COLUMNS[0]) };
  q.required = cell('Mandatory').toLowerCase() !== 'no';
  fillOptions(q, rawCell('Options'), rawCell(HINDI_COLUMNS[1]));
  return q;
}

/** Is this option "Other"? The English text, or (no English) the Hindi "अन्य". */
const isOther = (o: Option) =>
  o.text.en.trim().toLowerCase() === OTHER_OPTION_TEXT.en.toLowerCase() ||
  (!o.text.en.trim() && o.text.hi.trim() === OTHER_OPTION_TEXT.hi);

/**
 * Set a question's options (or matrix rows and scale) from its English and Hindi Options
 * cells, for its type; a subjective question has none. Used on import, and when the author
 * picks a type for a question imported as subjective (reducer `set-qtype`).
 */
export function fillOptions(q: Question, enCell: string, hiCell: string): void {
  const en = lines(enCell);
  const hi = lines(hiCell);
  if (q.type === 'single-choice' || q.type === 'multi-choice') {
    q.options = pairLines(en, hi);
  } else if (q.type === 'single-choice-other') {
    // The sheet lists the real options; "Other" is always the last one (added if not written).
    const options = pairLines(en, hi);
    const last = options[options.length - 1];
    if (last && isOther(last)) options.pop();
    q.options = [...options, newOption(OTHER_OPTION_TEXT.en, OTHER_OPTION_TEXT.hi)];
  } else if (q.type === 'matrix-rating') {
    const enMatrix = matrixCell(enCell);
    const hiMatrix = matrixCell(hiCell);
    q.scale = { en: enMatrix.scale.join(', '), hi: hiMatrix.scale.join(', ') };
    q.rows = pairLines(enMatrix.rows, hiMatrix.rows);
  }
}

/**
 * The option ids a Show if Option cell names. One option per line if the cell has line breaks
 * (what Download CSV writes when an option's text holds a comma); otherwise like sessionCreator
 * reads it: the whole cell as one option first, then comma-separated texts. Returns the texts
 * that match no option, or more than one, as `unmatched`. An option named twice counts once.
 */
function matchOptions(trigger: Question, cell: string): { ids: string[]; unmatched: string[] } {
  const find = (text: string) => trigger.options.filter((o) => o.text.en.trim() === text);
  const whole = find(cell);
  if (!cell.includes('\n') && whole.length === 1) return { ids: [whole[0].id], unmatched: [] };
  const ids: string[] = [];
  const unmatched: string[] = [];
  for (const part of cell
    .split(cell.includes('\n') ? /\r?\n/ : ',')
    .map((p) => p.trim())
    .filter(Boolean)) {
    const found = find(part);
    if (found.length !== 1) unmatched.push(part);
    else if (!ids.includes(found[0].id)) ids.push(found[0].id);
  }
  return { ids, unmatched };
}

const REDO_CONDITION =
  'Remove this condition and add it again with "Show only if…", or fix the CSV and import it again.';

/** Parse a CSV file's text into an unsaved form; the title comes from the file name. */
export function formFromCsv(text: string, fileName: string): CsvImportResult {
  // Always a comma: left to guess, Papa could take a file for tab- or semicolon-separated.
  const parsed = Papa.parse<string[]>(text.replace(/^\uFEFF/, ''), {
    delimiter: ',',
    skipEmptyLines: 'greedy',
  });
  const quoteError = parsed.errors.find((e) => e.type === 'Quotes');
  if (quoteError)
    return {
      ok: false,
      errors: [`Row ${(quoteError.row ?? 0) + 1}: a quoted cell is never closed (a " is missing).`],
    };
  const [rawHeader, ...rawRows] = parsed.data;
  if (!rawHeader) return { ok: false, errors: ['The file is empty.'] };

  // ---- the column names must be the export's ----
  const header = rawHeader.map((h) => h.trim());
  // A trailing column without a name and without data (some spreadsheet apps add one) is fine.
  const blankColumn = (i: number) => rawRows.every((row) => !(row[i] ?? '').trim());
  const errors: string[] = [];
  const named = header.filter((h, i) => h || !blankColumn(i));
  const hindiPresent = HINDI_COLUMNS.filter((c) => named.includes(c));
  if (hindiPresent.length === 1)
    errors.push(
      `"${hindiPresent[0]}" needs "${HINDI_COLUMNS.find((c) => c !== hindiPresent[0])}" too (the Hindi columns come as a pair).`
    );
  const expected = sheetColumns(hindiPresent.length > 0);
  const missing = sheetColumns(false).filter((c) => !named.includes(c));
  const extra = named.filter((c) => !expected.includes(c));
  const repeated = named.filter((c, i) => c && named.indexOf(c) !== i);
  if (missing.length) errors.push(`Missing column(s): ${missing.map((c) => `"${c}"`).join(', ')}.`);
  if (extra.length)
    errors.push(
      `Column(s) not in the format: ${extra.map((c) => (c ? `"${c}"` : 'a column with no name')).join(', ')}.`
    );
  if (repeated.length)
    errors.push(
      `Column(s) given twice: ${Array.from(new Set(repeated))
        .map((c) => `"${c}"`)
        .join(', ')}.`
    );
  if (errors.length) return { ok: false, errors };

  // A row with filled cells past the last column: an unquoted comma split a cell, and the
  // cells after it moved right (the last ones would be dropped without a word).
  const overflowing = rawRows
    .map((row, i) => ({ row, number: i + 2 }))
    .filter(({ row }) => row.slice(header.length).some((cell) => cell.trim()))
    .map(({ number }) => number);
  if (overflowing.length)
    return {
      ok: false,
      errors: overflowing.map(
        (n) =>
          `Row ${n} has more cells than there are columns. A comma inside a cell needs the cell in quotes ("like, this").`
      ),
    };

  const index = new Map(header.map((h, i) => [h, i]));
  const rows = rawRows.filter((row) => row.some((cell) => cell.trim()));
  if (rows.length === 0)
    return { ok: false, errors: ['The file has the column names but no questions.'] };

  // ---- rows -> sections and questions ----
  const sections: Section[] = [];
  const byKey = new Map<string, Question[]>();
  const conditions: { q: Question; key: string; options: string }[] = [];
  let hindiUsed = false;
  for (const row of rows) {
    const rawCell = (column: string) => {
      const i = index.get(column);
      return i == null ? '' : (row[i] ?? '');
    };
    const cell = (column: string) => rawCell(column).trim();
    const theme = cell('Theme');
    if (sections.length === 0 || sections[sections.length - 1].title !== theme)
      sections.push(newSection(theme));
    const q = rowQuestion(cell, rawCell);
    sections[sections.length - 1].questions.push(q);
    if (cell(HINDI_COLUMNS[0]) || cell(HINDI_COLUMNS[1])) hindiUsed = true;
    const key = cell('Key');
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), q]);
    if (cell('Show if Question') || cell('Show if Option'))
      conditions.push({ q, key: cell('Show if Question'), options: cell('Show if Option') });
  }

  // ---- Show if Question / Show if Option -> conditions ----
  // Option texts that matched nothing are noted once every condition is set, so the note can
  // name the trigger by the label the author sees (1, 2a), not by its CSV Key.
  const unmatchedOptions: { q: Question; trigger: Question; texts: string[] }[] = [];
  const position = new Map(sections.flatMap((sec) => sec.questions).map((q, i) => [q, i]));
  for (const { q, key, options } of conditions) {
    q.cond = { on: true, src: null, opts: [] };
    const triggers = key ? (byKey.get(key) ?? []) : [];
    if (!key) {
      q.importCond = `Show if Option is filled in but Show if Question is empty. ${REDO_CONDITION}`;
    } else if (triggers.length !== 1) {
      q.importCond = `Show if Question "${key}": ${
        triggers.length ? 'more than one row has this Key' : 'no row has this Key'
      }. ${REDO_CONDITION}`;
    } else if (position.get(triggers[0])! >= position.get(q)!) {
      // Not linked: quiz-backend refuses such a show_if outright (422), even in a draft.
      q.importCond = `Show if Question "${key}" is ${
        triggers[0] === q ? 'this question itself' : 'a question below this one'
      }; a follow-up must come after the question it depends on. ${REDO_CONDITION}`;
    } else if (!CHOICE_TYPES.includes(triggers[0].type)) {
      q.importCond = `Show if Question "${key}" is not a choice question, so it has no options to show this question. ${REDO_CONDITION}`;
    } else {
      q.cond.src = triggers[0].id;
      if (options) {
        const { ids, unmatched } = matchOptions(triggers[0], options);
        q.cond.opts = ids;
        if (unmatched.length) unmatchedOptions.push({ q, trigger: triggers[0], texts: unmatched });
      }
      // An empty Show if Option, or a follow-up not right after its trigger, is shown by the
      // builder's own checks.
    }
  }

  const state: FormState = {
    name: fileName.replace(/\.csv$/i, '').trim(),
    header: '',
    langs: { en: true, hi: hindiUsed },
    sections,
  };
  const labels = questionLabels(state);
  for (const { q, trigger, texts } of unmatchedOptions)
    q.importCond = `Show if Option: ${texts.map((t) => `"${t}"`).join(', ')} ${
      texts.length === 1 ? 'is not an option' : 'are not options'
    } of Q.${labels[trigger.id]} (or match more than one). Pick the option(s) that show this question.`;
  return { ok: true, state };
}

/** The example form behind "Download template": every question type, a follow-up, Hindi. */
export function templateForm(): FormState {
  const study = newQuestion('single-choice');
  study.text = { en: 'Do you study every day?', hi: 'क्या आप रोज़ पढ़ते हैं?' };
  study.options = [newOption('Yes', 'हाँ'), newOption('No', 'नहीं')];

  const hours = newFollowUp(study, [study.options[0].id]);
  hours.type = 'subjective';
  hours.text = { en: 'How many hours a day?', hi: 'दिन में कितने घंटे?' };

  const subjects = newQuestion('multi-choice');
  subjects.text = { en: 'Which subjects do you find hard?', hi: 'कौन से विषय आपको कठिन लगते हैं?' };
  subjects.options = [
    newOption('Physics', 'भौतिकी'),
    newOption('Chemistry', 'रसायन'),
    newOption('Maths', 'गणित'),
  ];
  subjects.required = false;

  const place = newQuestion('single-choice-other');
  place.text = { en: 'Where do you study?', hi: 'आप कहाँ पढ़ते हैं?' };
  place.options = [
    newOption('Home', 'घर'),
    newOption('Library', 'पुस्तकालय'),
    newOption(OTHER_OPTION_TEXT.en, OTHER_OPTION_TEXT.hi),
  ];

  const habits = newSection('Study habits');
  habits.questions = [study, hours, subjects, place];

  const rating = newQuestion('matrix-rating');
  rating.text = { en: 'How are these classes for you?', hi: 'ये कक्षाएँ आपके लिए कैसी हैं?' };
  rating.scale = { en: 'Hard, Okay, Easy', hi: 'कठिन, ठीक, आसान' };
  rating.rows = [newOption('Physics', 'भौतिकी'), newOption('Maths', 'गणित')];

  const classes = newSection('Classes');
  classes.questions = [rating];

  return {
    name: 'Form import template',
    header: '',
    langs: { en: true, hi: true },
    sections: [habits, classes],
  };
}

/** Where the Forms list's import dialog leaves the parsed form for /forms/create?import=1. */
export const IMPORT_STORAGE_KEY = 'form-builder:csv-import';

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null;
const isText = (v: unknown) => isObject(v) && typeof v.en === 'string' && typeof v.hi === 'string';
const isOptionList = (v: unknown) =>
  Array.isArray(v) && v.every((o) => isObject(o) && typeof o.id === 'string' && isText(o.text));

/**
 * Is a stored import (sessionStorage) a form the builder can open? It is written by this
 * app, but may be from an older version of it or edited by hand, and a bad one would crash
 * the builder; then the page says there is nothing to show instead.
 */
export function isStoredImport(value: unknown): value is FormState {
  return (
    isObject(value) &&
    typeof value.name === 'string' &&
    typeof value.header === 'string' &&
    isObject(value.langs) &&
    typeof value.langs.hi === 'boolean' &&
    Array.isArray(value.sections) &&
    value.sections.every(
      (s) =>
        isObject(s) &&
        typeof s.id === 'string' &&
        typeof s.title === 'string' &&
        Array.isArray(s.questions) &&
        s.questions.every(
          (q) =>
            isObject(q) &&
            typeof q.id === 'string' &&
            QUESTION_TYPES.includes(q.type as QuestionType) &&
            isText(q.text) &&
            isOptionList(q.options) &&
            isOptionList(q.rows) &&
            isText(q.scale) &&
            typeof q.required === 'boolean' &&
            isObject(q.cond) &&
            typeof q.cond.on === 'boolean' &&
            (q.cond.src === null || typeof q.cond.src === 'string') &&
            Array.isArray(q.cond.opts)
        )
    )
  );
}
