'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { IMPORT_STORAGE_KEY } from '../lib/csvImport';
import { FormState } from '../lib/types';
import { FormBuilder } from './FormBuilder';

/**
 * /forms/create?import=1: the builder filled in with the form the Forms list's import dialog
 * parsed from a CSV (decision D30), unsaved until Save. The dialog leaves it in sessionStorage
 * (kept, so a page refresh shows it again).
 */
export function ImportedFormBuilder() {
  const [form, setForm] = useState<FormState | null | undefined>(undefined);

  useEffect(() => {
    try {
      const stored = sessionStorage.getItem(IMPORT_STORAGE_KEY);
      setForm(stored ? (JSON.parse(stored) as FormState) : null);
    } catch {
      setForm(null);
    }
  }, []);

  if (form === undefined) return <p className='text-sm text-muted-foreground'>Loading…</p>;
  if (form === null)
    return (
      <p className='text-sm text-muted-foreground'>
        There is no imported form to show.{' '}
        <Link href='/forms' className='underline'>
          Import the CSV again from the Forms list.
        </Link>
      </p>
    );
  return <FormBuilder mode='create' initial={form} imported />;
}
