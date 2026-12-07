import {
  ActiveDaysOptions,
  CourseOptions,
  GradeOptions,
  OptionalLimitOptions,
  SessionTypeOptions,
  StreamOptions,
  TestFormatOptions,
  TestPlatformOptions,
  TestPurposeOptions,
  TestTypeOptions,
  GurukulFormatOptions,
  QuizLanguageOptions,
} from '@/Constants';
import { absoluteLink } from '@/lib/utils';
import { isBefore } from 'date-fns';
import { z } from 'zod';
import { Platform } from './enums';

const LEGACY_CMS_HOST = 'cms.peerlearning.com';
const NEW_CMS_HOSTS = new Set(['new-cms.avantifellows.org', 'staging-new-cms.avantifellows.org']);
const NEW_CMS_TEST_PATHS = new Set(['/test', '/tests/edit-test']);

function isPositiveIntParam(url: URL, key: string, required: boolean): boolean {
  const rawValue = url.searchParams.get(key);
  if (rawValue === null) return !required;
  return /^\d+$/.test(rawValue) && Number(rawValue) > 0;
}

/** True for a new-CMS (nex-gen-cms) test link, whose marks live on each question. */
export function isNewCmsUrl(value: string | undefined): boolean {
  if (!value) return false;
  try {
    return NEW_CMS_HOSTS.has(new URL(value).hostname);
  } catch {
    return false;
  }
}

export function isValidCmsUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.hostname === LEGACY_CMS_HOST) return true;
    if (!NEW_CMS_HOSTS.has(url.hostname) || !NEW_CMS_TEST_PATHS.has(url.pathname)) return false;

    // Only the test id is required: the CMS shortened its test links to `/test?id=<id>`
    // (nex-gen-cms #170) and a problem belongs to exactly one curriculum (db-service #651),
    // so curriculum/grade never selected content. They stay validated when present.
    return (
      isPositiveIntParam(url, 'id', true) &&
      isPositiveIntParam(url, 'curriculum_id', false) &&
      isPositiveIntParam(url, 'grade_id', false)
    );
  } catch {
    return false;
  }
}

export const basicSchema = z
  .object({
    group: z.string({ required_error: 'This field is required' }).min(1, 'This field is required'),
    // Quiz sessions can target several quiz (parent) batches at once; the class
    // batch options are the union of those parents' children.
    parentBatch: z.array(z.string()).optional(),
    subBatch: z.array(z.string()).optional(),
    grade: z.coerce
      .number({
        required_error: 'This field is required',
        invalid_type_error: 'This field is required',
      })
      .refine(
        (value) => GradeOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    sessionType: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => SessionTypeOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    authType: z.string({ required_error: 'This field is required' }).optional().nullable(),
    activateSignUp: z.coerce.boolean(),
    isPopupForm: z.coerce.boolean(),
    noOfFieldsInPopup: z.coerce
      .number({
        required_error: 'This field is required',
        invalid_type_error: 'This is not a valid number',
      })
      .int()
      .min(0)
      .or(z.string().nullable()),
    isRedirection: z.coerce.boolean(),
    isIdGeneration: z.coerce.boolean(),
    signupFormId: z.coerce.number().optional().nullable(),
    popupFormId: z.coerce.number().optional().nullable(),
    platform: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => TestPlatformOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    name: z.string({ required_error: 'This field is required' }).min(1, 'This field is required'),
  })
  .superRefine((data, context) => {
    if (data.isPopupForm) {
      if (!data.noOfFieldsInPopup) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['noOfFieldsInPopup'],
        });
      }
      if (!data.popupFormId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['popupFormId'],
        });
      }
    }

    if (data.activateSignUp) {
      if (!data.signupFormId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['signupFormId'],
        });
      }
    }

    // Validation for sessions with Redirection = true
    if (data.isRedirection) {
      if (!data.authType) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['authType'],
        });
      }
    }

    if (data.platform === Platform.Quiz) {
      // Quiz platform validation
      if (!data.parentBatch?.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['parentBatch'],
        });
      }
    } else {
      // Live platform validation
      if (!data.subBatch?.length) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'This field is required',
          path: ['subBatch'],
        });
      }
    }
  });

export const quizSchema = z
  .object({
    course: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => CourseOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    stream: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => StreamOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    testFormat: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => TestFormatOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    testPurpose: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => TestPurposeOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    cmsUrl: z.string().optional(),
    // Form sessions: a form-builder form (formId) or a Google Sheet (legacy, cmsUrl).
    formSource: z.enum(['builder', 'sheet']).optional(),
    formId: z.string().optional(),
    // The picked form's languages (set by the picker) and the one chosen for the session:
    // "en", or a language shown under the English (D21).
    formLanguages: z.array(z.string()).optional(),
    formLanguage: z.string().optional(),
    sheetName: z.string().optional(),
    singlePageHeaderText: z.string().optional(),
    testType: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => TestTypeOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    gurukulFormatType: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => GurukulFormatOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    quizLanguage: z
      .string()
      .optional()
      .refine(
        (value) => !value || QuizLanguageOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    markingScheme: z.string().optional(),
    optionalLimit: z
      .string({ required_error: 'This field is required' })
      .refine(
        (value) => OptionalLimitOptions.some((option) => option.value === value),
        'Invalid option selected'
      ),
    isAdvancedFormat: z.coerce.boolean(),
    // "yes" / "no", with no default on create: every test session says explicitly whether
    // students have already sat this paper (stored as meta_data.is_retest).
    isRetest: z.enum(['yes', 'no']).optional(),
    showAnswers: z.coerce.boolean(),
    showScores: z.coerce.boolean(),
    requireAllQuestions: z.coerce.boolean().optional(),
    hideInGurukul: z.coerce.boolean().optional(),
    shuffle: z.coerce.boolean(),
    hasNextStep: z.coerce.boolean(),
    nextStepUrl: z.string().optional(),
    nextStepText: z.string().optional(),
  })
  .superRefine((data, context) => {
    if (data.testType !== 'form' && !data.isRetest) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Say whether students have already taken this paper',
        path: ['isRetest'],
      });
    }
    if (data.testType === 'form' && data.formSource !== 'sheet') {
      // Form-builder form: a saved form must be picked; there is no link to check.
      if (!data.formId) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Pick a form',
          path: ['formId'],
        });
      }
    } else if (!data.cmsUrl || data.cmsUrl.trim() === '') {
      // CMS URL or Google Sheets link is required for every other session
      const fieldLabel = data.testType === 'form' ? 'Google Sheets link' : 'CMS URL';
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: `${fieldLabel} is required`,
        path: ['cmsUrl'],
      });
    } else {
      // Conditional validation based on test type
      if (data.testType === 'form') {
        // For forms, validate Google Sheets URL
        try {
          const url = new URL(data.cmsUrl);
          if (!data.cmsUrl.includes('docs.google.com/spreadsheets')) {
            context.addIssue({
              code: z.ZodIssueCode.custom,
              message: 'Please provide a valid Google Sheets link',
              path: ['cmsUrl'],
            });
          }
        } catch {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Please provide a valid Google Sheets link',
            path: ['cmsUrl'],
          });
        }
      } else {
        // For non-forms, validate CMS URL format
        if (!isValidCmsUrl(data.cmsUrl)) {
          context.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'Please provide a valid legacy or new CMS test URL',
            path: ['cmsUrl'],
          });
        }
      }
    }

    // hasNextStep validation
    if (data.hasNextStep) {
      if (!data.nextStepUrl || data.nextStepUrl.trim() === '') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Next step URL is required when next step is enabled',
          path: ['nextStepUrl'],
        });
      }
      if (!data.nextStepText || data.nextStepText.trim() === '') {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Next step text is required when next step is enabled',
          path: ['nextStepText'],
        });
      }
    }
  });

export const timelineSchema = z
  .object({
    startDate: z.coerce
      .date({
        required_error: 'This field is required',
        message: 'This is not a valid date and time',
      })
      .or(z.string()),
    endDate: z.coerce
      .date({
        required_error: 'This field is required',
        message: 'This is not a valid date and time',
      })
      .or(z.string()),
    isEnabled: z.coerce.boolean(),
    sessionPattern: z
      .string({
        required_error: 'Session pattern is required',
      })
      .refine((value) => ['continuous', 'weekly'].includes(value), 'Invalid session pattern'),
    activeDays: z
      .array(
        z
          .number({ required_error: 'This field is required' })
          .refine(
            (value) => ActiveDaysOptions.some((option) => option.value === value),
            'Invalid option selected'
          )
      )
      .optional(),
    testTakers: z.coerce
      .number({
        required_error: 'This field is required',
        message: 'This is not a valid number',
      })
      .int()
      .min(0, 'Test Takers must be greater than 0'),
  })
  .superRefine((data, context) => {
    // Validate that activeDays is provided for weekly session pattern
    if (data.sessionPattern === 'weekly' && (!data.activeDays || data.activeDays.length === 0)) {
      context.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Active days are required for weekly session pattern',
        path: ['activeDays'],
      });
    }

    const startDateTime = new Date(data.startDate);
    const endDateTime = new Date(data.endDate);

    if (data.sessionPattern === 'continuous') {
      // For continuous sessions, validate full datetime (date + time)
      if (isBefore(endDateTime, startDateTime)) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'End date and time must be after start date and time.',
          path: ['endDate'],
        });
      }
    } else if (data.sessionPattern === 'weekly') {
      // For weekly sessions, validate that end time > start time (same day comparison)
      const startTime = startDateTime.toTimeString();
      const endTime = endDateTime.toTimeString();

      if (endTime <= startTime) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'End time must be greater than start time.',
          path: ['endDate'],
        });
      }

      // Also validate that end date >= start date for weekly sessions
      if (isBefore(endDateTime.toDateString(), startDateTime.toDateString())) {
        context.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'End date must be greater than or equal to start date.',
          path: ['endDate'],
        });
      }
    }
  });

export const liveSchema = z
  .object({
    platformLink: z
      .string({ required_error: 'This field is required' })
      .transform((value) => (value.trim() ? absoluteLink(value) : ''))
      .pipe(z.string().url('This is not a valid url')),
    platformId: z.string({ required_error: 'This field is required' }),
    subject: z.array(z.string()).min(1, 'This field is required'),
    platform: z.string().optional().nullable(),
  })
  .refine(
    (data) => {
      if (Platform.Meet === data.platform) {
        return data.platformLink.includes('meet.google.com');
      } else if (Platform.Zoom === data.platform) {
        return data.platformLink.includes('zoom.us');
      } else if (Platform.Youtube === data.platform) {
        return data.platformLink.includes('youtube.com');
      } else if (Platform.Plio === data.platform || Platform.SPlio === data.platform) {
        return data.platformLink.includes('plio.in');
      } else {
        return true;
      }
    },
    (data) => ({
      message: `Platform link is not valid for ${data.platform}`,
      path: ['platformLink'],
    })
  );

export type basicFields = z.infer<typeof basicSchema>;
export type quizFields = z.infer<typeof quizSchema>;
export type liveFields = z.infer<typeof liveSchema>;
export type timelineFields = z.infer<typeof timelineSchema>;
