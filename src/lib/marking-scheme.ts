import { MARKING_SCHEMES } from '@/types';
import { isNewCmsUrl } from '@/types/form.types';

interface MarkingSchemeInput {
  testType?: string;
  course?: string;
  cmsUrl?: string;
}

/**
 * meta_data.marking_scheme for a new quiz session.
 *
 * - New-CMS tests: blank. Their marks (fractional allowed) are set per question in the CMS and
 *   built into the quiz; one "correct,wrong" string can't describe them (JEE Advanced has
 *   several schemes in one test), so nothing is written rather than a wrong "4,-1".
 * - Legacy-CMS CLAT / CA Foundation tests: "1,-0.25". The legacy CMS only stores whole-number
 *   marks, so this label is the one place the -0.25 lives: sessionCreator applies a fractional
 *   label to the quiz it builds. Defaulting these to "4,-1" is how 85 CLAT sessions were
 *   scored +4/-1 (fixed 30 Nov 2026).
 * - Homework and forms: "1, 0". Everything else: "4,-1".
 */
export function defaultMarkingScheme({ testType, course, cmsUrl }: MarkingSchemeInput): string {
  if (testType === 'homework' || testType === 'form') return MARKING_SCHEMES['1, 0'];
  if (isNewCmsUrl(cmsUrl)) return '';
  // By course (the exam), not stream: CUET Humanities sessions use stream "clat" and are +5/-1.
  if (course === 'CLAT' || course === 'CA Foundation') {
    return MARKING_SCHEMES['1,-0.25'];
  }
  return MARKING_SCHEMES['4,-1'];
}
