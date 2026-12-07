/**
 * @jest-environment node
 */
// CSV (the Download CSV format) -> an unsaved form (decision D30).
import { formToCsv, formToSheetRows } from './csv';
import { formFromCsv, isStoredImport, templateForm } from './csvImport';
import { toDefinition } from './definition';
import { formProblems, newOption, newQuestion, newSection, seedExample } from './model';
import { reducer } from './reducer';
import { FormState, Question } from './types';

const HEADER = 'Theme,Key,Question,Question Type,Options,Mandatory,Show if Question,Show if Option';

function imported(csv: string, fileName = 'Test form.csv'): FormState {
  const result = formFromCsv(csv, fileName);
  if (!result.ok) throw new Error(result.errors.join(' | '));
  return result.state;
}

const questions = (state: FormState): Question[] => state.sections.flatMap((s) => s.questions);
const problemsOf = (state: FormState, q: Question) =>
  formProblems(state)
    .filter((p) => p.qid === q.id)
    .map((p) => p.message);

describe('formFromCsv — round trip with Download CSV', () => {
  it.each([
    ['the example form (bilingual, follow-ups, matrix)', seedExample()],
    ['the template', templateForm()],
  ])('imports %s back as the same sheet', (_, form) => {
    const state = imported(formToCsv(form), `${form.name}.csv`);
    expect(formToSheetRows(state)).toEqual(formToSheetRows(form));
    expect(state.name).toBe(form.name);
    expect(state.header).toBe('');
    expect(state.langs.hi).toBe(true);
  });

  it('gives a complete form no problems (the template is ready to save)', () => {
    expect(formProblems(imported(formToCsv(templateForm()), 'x.csv'))).toEqual([]);
  });

  it('keeps sections apart when their names clash ("Intro", "Intro", "Intro (2)")', () => {
    const sections = ['Intro', 'Intro', 'Intro (2)'].map((title, i) => {
      const section = newSection(title);
      const q = newQuestion('subjective');
      q.text = { en: `q${i + 1}`, hi: '' };
      section.questions = [q];
      return section;
    });
    const form: FormState = { name: 'x', header: '', langs: { en: true, hi: false }, sections };
    const state = imported(formToCsv(form));
    expect(state.sections.map((s) => [s.title, s.questions.map((q) => q.text.en)])).toEqual([
      ['Intro', ['q1']],
      ['Intro (2)', ['q2']],
      ['Intro (2) (2)', ['q3']],
    ]);
  });

  it('keeps an English-only form English-only', () => {
    const form = { ...seedExample(), langs: { en: true as const, hi: false } };
    const state = imported(formToCsv(form));
    expect(state.langs.hi).toBe(false);
    expect(formToSheetRows(state)).toEqual(formToSheetRows(form));
  });
});

describe('formFromCsv — column names', () => {
  it('refuses missing, extra and repeated columns, naming them', () => {
    const result = formFromCsv('Theme,Baseline Questions,Options,Options,Notes\nA,q,,,', 'x.csv');
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.errors).toEqual([
      'Missing column(s): "Key", "Question", "Question Type", "Mandatory", "Show if Question", "Show if Option".',
      'Column(s) not in the format: "Baseline Questions", "Notes".',
      'Column(s) given twice: "Options".',
    ]);
  });

  it('wants both Hindi columns or neither', () => {
    const result = formFromCsv(`${HEADER},Question (Hindi)\nA,1,q,subjective,,Yes,,,क`, 'x.csv');
    expect(result.ok).toBe(false);
    if (!result.ok)
      expect(result.errors[0]).toBe(
        '"Question (Hindi)" needs "Options (Hindi)" too (the Hindi columns come as a pair).'
      );
  });

  it('accepts the columns in any order, with spaces, and ignores an empty trailing column', () => {
    const state = imported(
      ' Question Type ,Theme,Question,Key,Options,Mandatory,Show if Question,Show if Option,\n' +
        'subjective,A,Why?,1,,No,,,\n'
    );
    expect(questions(state)).toHaveLength(1);
    expect(questions(state)[0]).toMatchObject({
      type: 'subjective',
      text: { en: 'Why?' },
      required: false,
    });
  });

  it('refuses a row with more cells than columns (an unquoted comma), naming the row', () => {
    // Own review of #119: "Yes,Maybe" unquoted put "Maybe" in a 9th cell, dropped silently.
    const result = formFromCsv(
      `${HEADER}\nS,1,Do you study?,single-choice,"Yes\nNo\nMaybe",Yes,,\nS,1a,Why?,subjective,,Yes,1,Yes,Maybe\n`,
      'x.csv'
    );
    expect(result).toEqual({
      ok: false,
      errors: [
        'Row 3 has more cells than there are columns. A comma inside a cell needs the cell in quotes ("like, this").',
      ],
    });
    // Empty extra cells (a trailing comma) are still fine.
    expect(formFromCsv(`${HEADER}\nS,1,Why?,subjective,,Yes,,,,\n`, 'x.csv').ok).toBe(true);
  });

  it('always splits on commas (a semicolon-separated file is refused, not guessed)', () => {
    const result = formFromCsv(
      `${HEADER.replace(/,/g, ';')}\nA;1;Why?;subjective;;Yes;;\n`,
      'x.csv'
    );
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/^Missing column\(s\): "Theme", "Key"/);
  });

  it('refuses a file with no rows, an empty file and an unclosed quote', () => {
    expect(formFromCsv(HEADER, 'x.csv')).toEqual({
      ok: false,
      errors: ['The file has the column names but no questions.'],
    });
    expect(formFromCsv('', 'x.csv')).toEqual({ ok: false, errors: ['The file is empty.'] });
    expect(formFromCsv(`${HEADER}\nA,1,"q,subjective,,,,`, 'x.csv').ok).toBe(false);
  });
});

describe('formFromCsv — rows', () => {
  it('starts a new section whenever Theme changes, keeping the row order', () => {
    const state = imported(
      `${HEADER}\nA,1,q1,subjective,,,,\nB,2,q2,subjective,,,,\nA,3,q3,subjective,,,,\n`
    );
    expect(state.sections.map((s) => [s.title, s.questions.map((q) => q.text.en)])).toEqual([
      ['A', ['q1']],
      ['B', ['q2']],
      ['A', ['q3']],
    ]);
  });

  it('adds "Other" to single-choice-other (once) and reads Mandatory', () => {
    const state = imported(
      `${HEADER}\nA,1,q1,single-choice-other,"Home\nSchool",,,\nA,2,q2,single-choice-other,"Home\nother",no,,\n`
    );
    const [q1, q2] = questions(state);
    expect(q1.options.map((o) => o.text)).toEqual([
      { en: 'Home', hi: '' },
      { en: 'School', hi: '' },
      { en: 'Other', hi: 'अन्य' },
    ]);
    expect(q2.options.map((o) => o.text.en)).toEqual(['Home', 'Other']);
    // "Other" given only in Hindi is "Other" too, not an extra empty option (Deepansh's review).
    const [q3] = questions(
      imported(
        `${HEADER},Question (Hindi),Options (Hindi)\nA,1,Where?,single-choice-other,"Home\nSchool",,,,कहाँ,"घर\nस्कूल\nअन्य"\n`
      )
    );
    expect(q3.options.map((o) => o.text)).toEqual([
      { en: 'Home', hi: 'घर' },
      { en: 'School', hi: 'स्कूल' },
      { en: 'Other', hi: 'अन्य' },
    ]);
    expect([q1.required, q2.required]).toEqual([true, false]);
  });

  it('imports data problems as written, for the Save checks to show', () => {
    const state = imported(
      `${HEADER}\nA,1,,single-choice,Only one,,,\nA,2,Rate,matrix-rating,,,,\n`
    );
    const [q1, q2] = questions(state);
    expect(problemsOf(state, q1)).toEqual([
      'The question text is missing.',
      'Add at least two options.',
    ]);
    expect(problemsOf(state, q2)).toEqual([
      'Every rating row needs text.',
      'The rating scale is empty.',
    ]);
  });

  it('imports an unsupported type as subjective, flagged until the type is changed or kept', () => {
    let state = imported(
      `${HEADER}\nA,1,Marks per subject,matrix-numerical,"SUBJECTS:\nMaths\nPhysics",,,\n`
    );
    const [q] = questions(state);
    expect(q.type).toBe('subjective');
    expect(problemsOf(state, q)).toEqual([
      'Imported as subjective: the CSV\'s Question Type "matrix-numerical" isn\'t supported. Pick a type (its options are filled in from the CSV), or keep it as subjective. Its Options were: SUBJECTS: / Maths / Physics',
    ]);
    expect(problemsOf(reducer(state, { type: 'keep-imported-type', qid: q.id }), q)).toEqual([]);
    state = reducer(state, { type: 'set-qtype', qid: q.id, value: 'single-choice' });
    expect(problemsOf(state, q)).not.toContainEqual(expect.stringMatching(/^Imported/));
  });
});

describe('formFromCsv — picking a type for a question imported as subjective', () => {
  // Deepansh's review on #119: the CSV's options were lost, leaving two empty options.
  const csv =
    `${HEADER},Question (Hindi),Options (Hindi)\n` +
    'S,1,Do you study?,single-choise,"Yes\n\nMaybe",Yes,,,पढ़ते?,"हाँ\nनहीं\nशायद"\n' +
    'S,2,Rate,matrix-rate,"RATING_SCALE:\nLow\nHigh\n\nSUBJECTS:\nMaths",Yes,,,र,' +
    '"RATING_SCALE:\nकम\nज़्यादा\n\nSUBJECTS:\nगणित"\n';

  it('fills the options in from the CSV, English and Hindi, for the type picked', () => {
    let state = imported(csv);
    const [study, rate] = questions(state);
    state = reducer(state, { type: 'set-qtype', qid: study.id, value: 'single-choice' });
    state = reducer(state, { type: 'set-qtype', qid: rate.id, value: 'matrix-rating' });
    const [q1, q2] = questions(state);
    expect(q1.options.map((o) => o.text)).toEqual([
      { en: 'Yes', hi: 'हाँ' },
      { en: '', hi: 'नहीं' },
      { en: 'Maybe', hi: 'शायद' },
    ]);
    expect(q2.scale).toEqual({ en: 'Low, High', hi: 'कम, ज़्यादा' });
    expect(q2.rows.map((r) => r.text)).toEqual([{ en: 'Maths', hi: 'गणित' }]);
    expect([q1.importType, q2.importType]).toEqual([undefined, undefined]);
    // The empty English option is left for the Save checks, as on import.
    expect(problemsOf(state, q1)).toEqual(['An option has no text.']);
  });

  it('adds "Other" once for single-choice-other; a later type change fills nothing in again', () => {
    let state = imported(csv);
    const [study] = questions(state);
    state = reducer(state, { type: 'set-qtype', qid: study.id, value: 'single-choice-other' });
    expect(questions(state)[0].options.map((o) => o.text.en)).toEqual([
      'Yes',
      '',
      'Maybe',
      'Other',
    ]);
    state = reducer(state, { type: 'set-qtype', qid: study.id, value: 'subjective' });
    state = reducer(state, { type: 'set-qtype', qid: study.id, value: 'multi-choice' });
    // The note is gone, so nothing is filled in again: the options stay as edited, as for
    // any type change.
    expect(questions(state)[0].options.map((o) => o.text.en)).toEqual(['Yes', '', 'Maybe']);
  });
});

describe('formFromCsv — an option without Hindi keeps every option on its own line', () => {
  // Review on #119: a blank line in the Hindi cell was dropped, moving the next Hindi up.
  function bilingualForm(): FormState {
    const choice = newQuestion('single-choice');
    choice.text = { en: 'Did you share it?', hi: 'क्या आपने साझा किया?' };
    choice.options = [
      newOption('Yes', 'हाँ'),
      newOption('No', ''),
      newOption('Shared with family', 'परिवार के साथ'),
    ];
    const multi = newQuestion('multi-choice');
    multi.text = { en: 'Subjects?', hi: 'विषय?' };
    multi.options = [newOption('Physics', ''), newOption('Maths', 'गणित')];
    const other = newQuestion('single-choice-other');
    other.text = { en: 'Where?', hi: 'कहाँ?' };
    other.options = [
      newOption('Home', 'घर'),
      newOption('School', ''),
      newOption('Library', 'पुस्तकालय'),
      newOption('Other', 'अन्य'),
    ];
    const matrix = newQuestion('matrix-rating');
    matrix.text = { en: 'Rate', hi: 'रेटिंग' };
    matrix.scale = { en: 'Hard, Easy', hi: 'कठिन, आसान' };
    matrix.rows = [
      newOption('Physics', 'भौतिकी'),
      newOption('Chemistry', ''),
      newOption('Maths', 'गणित'),
    ];
    const section = newSection('A');
    section.questions = [choice, multi, other, matrix];
    return { name: 'Hindi gaps', header: '', langs: { en: true, hi: true }, sections: [section] };
  }

  it('keeps each Hindi text with its own option and matrix row', () => {
    const state = imported(formToCsv(bilingualForm()));
    const [choice, multi, other, matrix] = questions(state);
    expect(choice.options.map((o) => o.text)).toEqual([
      { en: 'Yes', hi: 'हाँ' },
      { en: 'No', hi: '' },
      { en: 'Shared with family', hi: 'परिवार के साथ' },
    ]);
    expect(multi.options.map((o) => o.text)).toEqual([
      { en: 'Physics', hi: '' },
      { en: 'Maths', hi: 'गणित' },
    ]);
    expect(other.options.map((o) => o.text)).toEqual([
      { en: 'Home', hi: 'घर' },
      { en: 'School', hi: '' },
      { en: 'Library', hi: 'पुस्तकालय' },
      { en: 'Other', hi: 'अन्य' },
    ]);
    expect(matrix.rows.map((r) => r.text)).toEqual([
      { en: 'Physics', hi: 'भौतिकी' },
      { en: 'Chemistry', hi: '' },
      { en: 'Maths', hi: 'गणित' },
    ]);
    expect(matrix.scale).toEqual({ en: 'Hard, Easy', hi: 'कठिन, आसान' });
    expect(formToSheetRows(state)).toEqual(formToSheetRows(bilingualForm()));
  });

  it('keeps a matrix row named "Subjects" as a row (only the first SUBJECTS: is a heading)', () => {
    // Own review of #119: the row was taken for the heading, and the Hindi rows shifted.
    const state = imported(
      `${HEADER},Question (Hindi),Options (Hindi)\n` +
        'S,1,Rate,matrix-rating,"RATING_SCALE:\nLow\nHigh\n\nSUBJECTS:\nPhysics\nSubjects\nMaths",Yes,,,र,' +
        '"RATING_SCALE:\nकम\nज़्यादा\n\nSUBJECTS:\nभौतिकी\nविषय\nगणित"\n'
    );
    const [q] = questions(state);
    expect(q.rows.map((r) => r.text)).toEqual([
      { en: 'Physics', hi: 'भौतिकी' },
      { en: 'Subjects', hi: 'विषय' },
      { en: 'Maths', hi: 'गणित' },
    ]);
    expect(q.scale).toEqual({ en: 'Low, High', hi: 'कम, ज़्यादा' });
  });

  it('drops a line that is blank in both languages (a stray empty line, not an option)', () => {
    const state = imported(
      `${HEADER},Question (Hindi),Options (Hindi)\n` +
        'A,1,q,single-choice,"Yes\n\nNo\n",,,,क,"हाँ\n\nनहीं\n"\n' +
        'A,2,r,matrix-rating,"RATING_SCALE:\nLow\n\nHigh\n\nSUBJECTS:\nMaths\n\nPhysics\n",,,,ख,\n'
    );
    const [q, r] = questions(state);
    expect(q.options.map((o) => o.text)).toEqual([
      { en: 'Yes', hi: 'हाँ' },
      { en: 'No', hi: 'नहीं' },
    ]);
    expect(r.scale.en).toBe('Low, High');
    expect(r.rows.map((o) => o.text.en)).toEqual(['Maths', 'Physics']);
  });
});

describe('formFromCsv — follow-ups', () => {
  const csv = (showIfQuestion: string, showIfOption: string, extraRows = '') =>
    `${HEADER}\nA,1,Study?,single-choice,"Yes, daily\nNo",,,\n${extraRows}` +
    `A,1a,How long?,subjective,,,${showIfQuestion},"${showIfOption}"\n`;

  it('links a follow-up by Key and option text (whole cell first, then comma-separated)', () => {
    const [trigger, followUp] = questions(imported(csv('1', 'Yes, daily')));
    expect(followUp.cond).toEqual({ on: true, src: trigger.id, opts: [trigger.options[0].id] });
    const [t2, f2] = questions(imported(csv('1', 'No, Yes, daily')));
    // not one option -> "No", "Yes", "daily": No matches, the other two are noted
    expect(f2.cond.opts).toEqual([t2.options[1].id]);
    expect(f2.importCond).toMatch(/^Show if Option: "Yes", "daily" are not options of Q\.1/);
  });

  it('notes a Key that no row has, or that two rows have', () => {
    let state = imported(csv('9', 'No'));
    let followUp = questions(state)[1];
    expect(followUp.cond).toEqual({ on: true, src: null, opts: [] });
    expect(problemsOf(state, followUp)[0]).toMatch(/^Show if Question "9": no row has this Key\./);

    state = imported(csv('1', 'No', 'A,1,Again?,subjective,,,,\n'));
    followUp = questions(state)[2];
    expect(problemsOf(state, followUp)[0]).toMatch(/more than one row has this Key/);
  });

  it('notes option texts that match no option, and clears the note on a condition edit', () => {
    let state = imported(csv('1', 'Maybe'));
    const [trigger, followUp] = questions(state);
    expect(problemsOf(state, followUp)).toEqual([
      'Show if Option: "Maybe" is not an option of Q.1 (or match more than one). Pick the option(s) that show this question.',
    ]);
    state = reducer(state, {
      type: 'cond-opt',
      qid: followUp.id,
      oid: trigger.options[1].id,
      checked: true,
    });
    expect(problemsOf(state, followUp)).toEqual([]);
  });

  it('leaves an empty Show if Option and a misplaced follow-up to the usual Save checks', () => {
    let state = imported(csv('1', ''));
    expect(problemsOf(state, questions(state)[1])).toEqual([
      'Pick the option(s) of Q.1 that show this question.',
    ]);
    state = imported(csv('1', 'No', 'A,2,Other question,subjective,,,,\n'));
    expect(problemsOf(state, questions(state)[2])[0]).toMatch(/must come right after Q\.1/);
  });

  it('does not link a trigger below, itself or a non-choice question, and notes why', () => {
    // Deepansh's review on #119: such a show_if made quiz-backend refuse even a draft (422).
    const state = imported(
      `${HEADER}\nSchool,a,Why not?,subjective,,Yes,c,No\n` +
        'School,b,Do you study every day?,single-choice,"Yes\nNo",Yes,,\n' +
        'School,b1,How many hours?,subjective,,Yes,b,Yes\n' +
        'School,c,Do you like school?,single-choice,"Yes\nNo",Yes,,\n' +
        'School,s,Myself?,single-choice,"Yes\nNo",Yes,s,Yes\n' +
        'School,t,Any comments?,subjective,,Yes,,\n' +
        'School,t1,More?,subjective,,Yes,t,Yes\n'
    );
    const [why, , hours, , self, , more] = questions(state);
    expect([why, self, more].map((q) => [q.cond.src, q.importCond])).toEqual([
      [
        null,
        expect.stringMatching(/^Show if Question "c" is a question below this one; a follow-up/),
      ],
      [null, expect.stringMatching(/^Show if Question "s" is this question itself;/)],
      [null, expect.stringMatching(/^Show if Question "t" is not a choice question,/)],
    ]);
    expect(hours.cond.src).not.toBeNull();
    expect(hours.importCond).toBeUndefined();
    // Nothing quiz-backend would refuse reaches it: these questions have no show_if.
    const sent = toDefinition(state).sections.flatMap((sec) => sec.questions);
    expect(sent.filter((q) => q.show_if).map((q) => q.text.en)).toEqual(['How many hours?']);
    // Download CSV no longer gives the misplaced row another question's Key.
    const keys = formToSheetRows(state)
      .slice(1)
      .map((row) => row[1]);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('round-trips a condition on several options when one of them has a comma', () => {
    // Deepansh's review on #119: "Yes, I already have this, No" could not be read back.
    const trigger = newQuestion('single-choice');
    trigger.text = { en: 'Do you have a phone?', hi: '' };
    trigger.options = [newOption('Yes, I already have this'), newOption('No'), newOption('Maybe')];
    const followUp = newQuestion('subjective');
    followUp.text = { en: 'Why?', hi: '' };
    followUp.cond = {
      on: true,
      src: trigger.id,
      opts: [trigger.options[0].id, trigger.options[1].id],
    };
    const section = newSection('S');
    section.questions = [trigger, followUp];
    const form: FormState = {
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections: [section],
    };
    // Written one option per line, since a comma list would be ambiguous.
    expect(formToSheetRows(form)[2][7]).toBe('Yes, I already have this\nNo');
    const [t, f] = questions(imported(formToCsv(form)));
    expect(f.importCond).toBeUndefined();
    expect(f.cond.opts).toEqual([t.options[0].id, t.options[1].id]);
    // A single option with a comma stays as it is (the sheet loader reads it as a whole).
    followUp.cond.opts = [trigger.options[0].id];
    expect(formToSheetRows(form)[2][7]).toBe('Yes, I already have this');
    // Without commas in the options, still comma-separated.
    followUp.cond.opts = [trigger.options[1].id, trigger.options[2].id];
    expect(formToSheetRows(form)[2][7]).toBe('No, Maybe');
  });

  it('reads one option per line, and counts an option named twice once', () => {
    const state = imported(
      `${HEADER}\nA,1,Study?,single-choice,"Yes, a lot\nNo\nSometimes",,,\n` +
        'A,1a,Why?,subjective,,,1,"Yes, a lot\nSometimes"\n' +
        'A,1b,How?,subjective,,,1,"No, No"\n'
    );
    const [study, why, how] = questions(state);
    expect(why.cond.opts).toEqual([study.options[0].id, study.options[2].id]);
    expect(how.cond.opts).toEqual([study.options[1].id]);
  });

  it('names the trigger by its label, not by its CSV Key', () => {
    const state = imported(
      `${HEADER}\nA,study,Study?,single-choice,"Yes\nNo",,,\nA,hours,How long?,subjective,,,study,Maybe\n`
    );
    expect(problemsOf(state, questions(state)[1])[0]).toMatch(/is not an option of Q\.1 /);
  });

  it('notes a Show if Option without a Show if Question', () => {
    const state = imported(csv('', 'No'));
    expect(problemsOf(state, questions(state)[1])[0]).toMatch(
      /^Show if Option is filled in but Show if Question is empty\./
    );
  });
});

describe('isStoredImport', () => {
  it('accepts an imported form as stored, and refuses anything else', () => {
    const state = imported(formToCsv(templateForm()));
    expect(isStoredImport(JSON.parse(JSON.stringify(state)))).toBe(true);
    const broken = JSON.parse(JSON.stringify(state));
    delete broken.sections[0].questions[0].cond;
    expect(isStoredImport(broken)).toBe(false);
    expect(isStoredImport({ ...state, sections: 'x' })).toBe(false);
    expect([null, 'x', 42, []].map(isStoredImport)).toEqual([false, false, false, false]);
  });
});
