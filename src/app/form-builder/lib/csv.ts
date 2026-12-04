/*
 * Export a form as a CSV in the Google Sheet form layout that sessionCreator already reads
 * (etl-data-flow `GsheetInterface.CSVFormQuestion` + `attach_display_conditions`): one row per
 * question, `Theme` = section, `Question` (the loader's accepted name for its `Baseline Questions`
 * column), `Options` one per line, matrix-rating as RATING_SCALE: / SUBJECTS:
 * blocks, follow-ups via `Key` / `Show if Question` / `Show if Option`. A bilingual form adds
 * `Question (Hindi)` and `Options (Hindi)` columns (the sheet flow itself ignores them).
 * Not in the sheet: the form's title (used for the file name) and its header text.
 * Import of the same format: csvImport.ts (decision D30).
 */

import { questionLabels } from './model';
import { FormState, Lang, Question } from './types';

const OTHER_OPTION_TEXT = 'Other';

/** The two columns a bilingual form adds (import: optional, as a pair). */
export const HINDI_COLUMNS = ['Question (Hindi)', 'Options (Hindi)'] as const;

/** The sheet's columns, in order; `hindi` adds the Hindi ones after their English column. */
export function sheetColumns(hindi: boolean): string[] {
  return [
    'Theme',
    'Key',
    'Question',
    ...(hindi ? [HINDI_COLUMNS[0]] : []),
    'Question Type',
    'Options',
    ...(hindi ? [HINDI_COLUMNS[1]] : []),
    'Mandatory',
    'Show if Question',
    'Show if Option',
  ];
}

/** "a, b , c" -> ["a", "b", "c"] — the matrix-rating scale, split like quiz-backend does. */
const splitScale = (value: string): string[] =>
  value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

/**
 * `name`, or "name (2)", "name (3)"… — the first one not in `used` (which it is then added
 * to). Checking the whole set means a renamed "Intro (2)" can't clash with a real "Intro (2)".
 */
function uniqueName(name: string, used: Set<string>): string {
  let candidate = name;
  for (let n = 2; used.has(candidate); n++) candidate = `${name} (${n})`;
  used.add(candidate);
  return candidate;
}

/** The Options cell of a question, in one language. */
function optionsCell(q: Question, lang: Lang): string {
  switch (q.type) {
    case 'single-choice':
    case 'multi-choice':
      return q.options.map((o) => o.text[lang].trim()).join('\n');
    case 'single-choice-other': {
      // The sheet lists only the real options; sessionCreator appends "Other" itself.
      const options = [...q.options];
      const last = options[options.length - 1];
      if (last && last.text.en.trim().toLowerCase() === OTHER_OPTION_TEXT.toLowerCase())
        options.pop();
      return options.map((o) => o.text[lang].trim()).join('\n');
    }
    case 'matrix-rating':
      return [
        'RATING_SCALE:',
        ...splitScale(q.scale[lang]),
        '',
        'SUBJECTS:',
        ...q.rows.map((r) => r.text[lang].trim()),
      ].join('\n');
    case 'subjective':
      return '';
  }
}

/**
 * The Key of each question: its label as the builder shows it (1, 1a, 2…). A follow-up placed
 * above its trigger (possible only through a CSV import; the builder shows it as a problem) is
 * labelled by its position, which can be another question's number — and so can its own
 * follow-ups (4 -> 4a). The sheet needs every Key once, so these get the first free
 * "label (n)" instead, after the correctly placed questions have kept theirs. Show if Question
 * still names the real trigger, so an import brings the same problem back and nothing else
 * breaks.
 */
function sheetKeys(state: FormState): Record<string, string> {
  const labels = questionLabels(state);
  const order = state.sections.flatMap((s) => s.questions);
  const position = new Map(order.map((q, i) => [q.id, i]));
  // Misplaced, or a follow-up of a misplaced question (its trigger is earlier, so already set).
  const offPlace = new Set<string>();
  order.forEach((q, i) => {
    const src = q.cond.on && q.cond.src ? position.get(q.cond.src) : undefined;
    if (src != null && (src >= i || offPlace.has(order[src].id))) offPlace.add(q.id);
  });
  const used = new Set(order.filter((q) => !offPlace.has(q.id)).map((q) => labels[q.id]));
  const keys: Record<string, string> = {};
  for (const q of order)
    keys[q.id] = offPlace.has(q.id) ? uniqueName(labels[q.id], used) : labels[q.id];
  return keys;
}

/** One row per question, the header row first. */
export function formToSheetRows(state: FormState): string[][] {
  const hindi = state.langs.hi;
  const keys = sheetKeys(state);
  const questions = new Map(state.sections.flatMap((s) => s.questions).map((q) => [q.id, q]));

  const header = sheetColumns(hindi);

  // The sheet groups questions by Theme, so every section needs its own non-empty name.
  const usedThemes = new Set<string>();
  const themes = state.sections.map((section, index) =>
    uniqueName(section.title.trim() || `Section ${index + 1}`, usedThemes)
  );

  const rows = state.sections.flatMap((section, sIndex) =>
    section.questions.map((q) => {
      const trigger = q.cond.on && q.cond.src ? questions.get(q.cond.src) : undefined;
      const showIfTexts = trigger
        ? trigger.options.filter((o) => q.cond.opts.includes(o.id)).map((o) => o.text.en.trim())
        : [];
      // Comma-separated, as the sheet loader reads it. If one of several options holds a comma
      // itself, a comma list would be ambiguous: then one option per line (csvImport reads it;
      // the sheet loader can't, as it couldn't read the comma list either).
      const showIfOption = showIfTexts.join(
        showIfTexts.length > 1 && showIfTexts.some((t) => t.includes(',')) ? '\n' : ', '
      );
      return [
        themes[sIndex],
        keys[q.id],
        q.text.en.trim(),
        ...(hindi ? [q.text.hi.trim()] : []),
        q.type,
        optionsCell(q, 'en'),
        ...(hindi ? [optionsCell(q, 'hi')] : []),
        q.required ? 'Yes' : 'No',
        trigger ? keys[trigger.id] : '',
        showIfOption,
      ];
    })
  );
  return [header, ...rows];
}

/** RFC 4180: quote a cell that holds a comma, quote or line break; double inner quotes. */
const csvCell = (value: string): string =>
  /[",\r\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/** The CSV text (CRLF rows). Starts with a byte-order mark so Excel reads Hindi as UTF-8. */
export function formToCsv(state: FormState): string {
  return (
    '\uFEFF' +
    formToSheetRows(state)
      .map((row) => row.map(csvCell).join(','))
      .join('\r\n')
  );
}

/** A file name from the form title: "Study Habits (v2)" -> "Study Habits (v2).csv". */
export function csvFileName(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return `${name || 'form'}.csv`;
}

/** Download the form as a CSV file (browser only). */
export function downloadFormCsv(state: FormState): void {
  const blob = new Blob([formToCsv(state)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = csvFileName(state.name);
  document.body.appendChild(link);
  link.click();
  link.remove();
  // Not right away: some browsers (Safari, Firefox) can still be starting the download.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
