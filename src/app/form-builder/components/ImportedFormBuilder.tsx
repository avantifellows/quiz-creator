'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { IMPORT_STORAGE_KEY, isStoredImport } from '../lib/csvImport';
import { FormState } from '../lib/types';
import { FormBuilder } from './FormBuilder';

/**
 * /forms/create?import=1: the builder filled in with the form the Forms list's import dialog
 * parsed from a CSV (decision D30), unsaved until Save. The dialog leaves it in sessionStorage
 * (kept, so a page refresh shows it again; FormBuilder clears it once the form is saved).
 */
export function ImportedFormBuilder() {
  const [form, setForm] = useState<FormState | null | undefined>(undefined);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(IMPORT_STORAGE_KEY);
      const parsed: unknown = stored ? JSON.parse(stored) : null;
      setForm(isStoredImport(parsed) ? parsed : null);
    } catch {
      setForm(null);
    }
  }, []);

  if (form === undefined) return <p className='text-sm text-muted-foreground'>Loading…</p>;
  if (form === null)
    return (
      <p className='text-sm text-muted-foreground'>
        Nothing to show here: this import was already saved, or it was opened in another tab.{' '}
        <Link href='/forms' className='underline'>
          Go to the Forms list.
        </Link>
      </p>
    );
  return <FormBuilder mode='create' initial={form} imported />;
}
