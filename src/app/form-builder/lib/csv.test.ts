/**
 * @jest-environment node
 */
// Form -> Google Sheet form CSV (the layout etl-data-flow's sessionCreator reads).
import { csvFileName, formToCsv, formToSheetRows } from './csv';
import { newOption, newQuestion, newSection, seedExample } from './model';
import { FormState } from './types';

const englishOnly = (state: FormState): FormState => ({ ...state, langs: { en: true, hi: false } });

/** Minimal RFC 4180 reader, to check the CSV text parses back into the same rows. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\r' && text[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i++;
    } else cell += c;
  }
  row.push(cell);
  rows.push(row);
  return rows;
}

describe('formToSheetRows', () => {
  it('writes the sheet-form columns, English only', () => {
    const [header, ...rows] = formToSheetRows(englishOnly(seedExample()));
    expect(header).toEqual([
      'Theme',
      'Key',
      'Question',
      'Question Type',
      'Options',
      'Mandatory',
      'Show if Question',
      'Show if Option',
    ]);
    expect(rows).toEqual([
      [
        'Friends Support',
        '1',
        'Do you have a friend or group of friends who help each other with studying?',
        'single-choice',
        'Yes, I already have this\nNo, not yet',
        'Yes',
        '',
        '',
      ],
      [
        'Friends Support',
        '1a',
        'Which of these do you have a friend / group of friends for?',
        'multi-choice',
        'Doubt solving\nRevision\nMotivation',
        'Yes',
        '1',
        'Yes, I already have this',
      ],
      [
        'Coaching',
        '2',
        'Do you go for offline coaching classes?',
        'single-choice',
        'Yes\nNo',
        'Yes',
        '',
        '',
      ],
      [
        'Coaching',
        '2a',
        'Is travel to coaching a problem for you?',
        'single-choice',
        'Yes\nSometimes\nNo',
        'Yes',
        '2',
        'Yes',
      ],
      [
        'Coaching',
        '2b',
        'How often does each of these happen?',
        'matrix-rating',
        'RATING_SCALE:\nNot at all\nSomewhat\nA lot\n\nSUBJECTS:\nYou miss class due to travel\nYou reach late',
        'No',
        '2',
        'Yes',
      ],
    ]);
  });

  it('adds Hindi question and options columns for a bilingual form', () => {
    const [header, first, , , , matrix] = formToSheetRows(seedExample());
    expect(header).toEqual([
      'Theme',
      'Key',
      'Question',
      'Question (Hindi)',
      'Question Type',
      'Options',
      'Options (Hindi)',
      'Mandatory',
      'Show if Question',
      'Show if Option',
    ]);
    expect(first[3]).toBe(
      'क्या आपके कोई मित्र या मित्रों का समूह है जो पढ़ाई में एक-दूसरे की मदद करते हैं?'
    );
    expect(first[6]).toBe('हाँ, मेरे पास यह है\nनहीं, अभी नहीं');
    expect(matrix[6]).toBe(
      'RATING_SCALE:\nबिलकुल नहीं\nकुछ हद तक\nबहुत\n\nSUBJECTS:\nयात्रा के कारण कक्षा छूट जाती है\nआप देर से पहुँचते हैं'
    );
  });

  it('leaves out the fixed "Other" option, lists several reveal options, keeps subjective empty', () => {
    const trigger = newQuestion('single-choice-other');
    trigger.text.en = 'Where do you study?';
    trigger.options = [newOption('Home'), newOption('Library'), newOption('Other', 'अन्य')];
    const followUp = newQuestion('subjective');
    followUp.text.en = 'Why?';
    followUp.cond = {
      on: true,
      src: trigger.id,
      opts: [trigger.options[0].id, trigger.options[2].id],
    };
    const section = newSection('');
    section.questions = [trigger, followUp];
    const [, first, second] = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections: [section],
    });
    expect(first.slice(0, 5)).toEqual([
      'Section 1',
      '1',
      'Where do you study?',
      'single-choice-other',
      'Home\nLibrary',
    ]);
    expect(second.slice(3)).toEqual(['subjective', '', 'Yes', '1', 'Home, Other']);
  });

  it('gives every section its own theme (the sheet groups rows by theme)', () => {
    const sections = ['Habits', '', 'Habits'].map((title) => {
      const section = newSection(title);
      section.questions = [newQuestion('subjective')];
      return section;
    });
    const rows = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections,
    });
    expect(rows.slice(1).map((row) => row[0])).toEqual(['Habits', 'Section 2', 'Habits (2)']);
  });

  it('gives a follow-up placed above its trigger a Key no other row has', () => {
    // Review on #119: rows A (a follow-up of C), B, C exported as Key 1, 1, 2.
    const why = newQuestion('subjective');
    const study = newQuestion('single-choice');
    study.options = [newOption('Yes'), newOption('No')];
    const hours = newQuestion('subjective');
    hours.cond = { on: true, src: study.id, opts: [study.options[0].id] };
    const school = newQuestion('single-choice');
    school.options = [newOption('Yes'), newOption('No')];
    why.cond = { on: true, src: school.id, opts: [school.options[1].id] };
    const section = newSection('School');
    section.questions = [why, study, hours, school];
    const rows = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections: [section],
    });
    // Key, then Show if Question / Show if Option: the others keep their builder numbers.
    expect(rows.slice(1).map((row) => [row[1], row[6], row[7]])).toEqual([
      ['1 (2)', '2', 'No'],
      ['1', '', ''],
      ['1a', '1', 'Yes'],
      ['2', '', ''],
    ]);
  });

  it('also gives the follow-ups of a misplaced follow-up a Key no other row has', () => {
    // Own review of #119: M (a follow-up of C, placed above it) is "4", so its follow-up F
    // was "4a" — the same Key as D1, the real follow-up of D (= 4).
    const choice = () => {
      const q = newQuestion('single-choice');
      q.options = [newOption('Yes'), newOption('No')];
      return q;
    };
    const [q1, q2, m, c, d] = [choice(), newQuestion('subjective'), choice(), choice(), choice()];
    const [q1a, f, d1] = [
      newQuestion('subjective'),
      newQuestion('subjective'),
      newQuestion('subjective'),
    ];
    q1a.cond = { on: true, src: q1.id, opts: [q1.options[0].id] };
    m.cond = { on: true, src: c.id, opts: [c.options[0].id] };
    f.cond = { on: true, src: m.id, opts: [m.options[0].id] };
    d1.cond = { on: true, src: d.id, opts: [d.options[0].id] };
    const section = newSection('S');
    section.questions = [q1, q1a, q2, m, f, c, d, d1];
    const rows = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections: [section],
    });
    expect(rows.slice(1).map((row) => [row[1], row[6]])).toEqual([
      ['1', ''],
      ['1a', '1'],
      ['2', ''],
      ['4 (2)', '3'],
      ['4a (2)', '4 (2)'],
      ['3', ''],
      ['4', ''],
      ['4a', '4'],
    ]);
  });

  it('never renames a section to a name another section already has', () => {
    // Review on #119: "Intro", "Intro", "Intro (2)" exported as Intro, Intro (2), Intro (2).
    const sections = ['Intro', 'Intro', 'Intro (2)', 'Section 4', ''].map((title) => {
      const section = newSection(title);
      section.questions = [newQuestion('subjective')];
      return section;
    });
    const rows = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections,
    });
    expect(rows.slice(1).map((row) => row[0])).toEqual([
      'Intro',
      'Intro (2)',
      'Intro (2) (2)',
      'Section 4',
      'Section 5',
    ]);
  });

  it('writes a condition that is switched on but not set up yet as no condition', () => {
    const q = newQuestion('subjective');
    q.cond = { on: true, src: null, opts: [] };
    const section = newSection('A');
    section.questions = [q];
    const [, row] = formToSheetRows({
      name: 'x',
      header: '',
      langs: { en: true, hi: false },
      sections: [section],
    });
    expect(row.slice(-2)).toEqual(['', '']);
  });
});

describe('formToCsv', () => {
  it('starts with a byte-order mark and parses back into the same rows', () => {
    const state = seedExample();
    state.sections[0].questions[0].text.en = 'Say "hi", then\nanswer';
    const csv = formToCsv(state);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(parseCsv(csv.slice(1))).toEqual(formToSheetRows(state));
  });
});

describe('csvFileName', () => {
  it('uses the title without characters a file name cannot hold', () => {
    expect(csvFileName('Study Habits: Term 1/2 "v2"')).toBe('Study Habits Term 1 2 v2.csv');
    expect(csvFileName('  ')).toBe('form.csv');
  });
});
