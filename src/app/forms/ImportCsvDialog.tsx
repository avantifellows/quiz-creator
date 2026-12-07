'use client';

import { ChangeEvent, useState } from 'react';
import { useRouter } from 'next/navigation';
import { AlertCircle, Download, Upload } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { downloadFormCsv } from '@/app/form-builder/lib/csv';
import {
  COLUMN_GUIDE,
  IMPORT_STORAGE_KEY,
  formFromCsv,
  templateForm,
} from '@/app/form-builder/lib/csvImport';

/**
 * "Import CSV" on the Forms list (decision D30): pick a CSV in the Download CSV format; if its
 * columns match, the builder opens with the form (unsaved, problems shown). Otherwise the
 * dialog says what is wrong. Has the template and a column guide.
 */
export function ImportCsvDialog() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [errors, setErrors] = useState<{ file: string; messages: string[] } | null>(null);

  async function onFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // so choosing the same (fixed) file again fires again
    if (!file) return;
    let text: string;
    try {
      text = await file.text();
    } catch {
      setErrors({ file: file.name, messages: ['The file could not be read.'] });
      return;
    }
    const result = formFromCsv(text, file.name);
    if (!result.ok) {
      setErrors({ file: file.name, messages: result.errors });
      return;
    }
    try {
      sessionStorage.setItem(IMPORT_STORAGE_KEY, JSON.stringify(result.state));
    } catch {
      setErrors({ file: file.name, messages: ['The browser could not keep the imported form.'] });
      return;
    }
    setOpen(false);
    router.push('/forms/create?import=1');
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (!next) setErrors(null);
      }}
    >
      <DialogTrigger asChild>
        <Button variant='outline'>
          <Upload className='mr-1 h-4 w-4' /> Import CSV
        </Button>
      </DialogTrigger>
      <DialogContent className='max-h-[85vh] overflow-y-auto sm:max-w-xl'>
        <DialogHeader>
          <DialogTitle>Import a form from CSV</DialogTitle>
          <DialogDescription>
            Use the same format as Download CSV. The form opens in the builder, where anything
            missing is highlighted; nothing is saved until you click Save.
          </DialogDescription>
        </DialogHeader>

        <div className='flex flex-wrap items-center gap-2'>
          <Button asChild>
            <label className='cursor-pointer'>
              <Upload className='mr-1 h-4 w-4' /> Choose CSV file
              <input
                type='file'
                accept='.csv,text/csv'
                className='sr-only'
                onChange={onFile}
                aria-label='CSV file to import'
              />
            </label>
          </Button>
          <Button type='button' variant='outline' onClick={() => downloadFormCsv(templateForm())}>
            <Download className='mr-1 h-4 w-4' /> Download template
          </Button>
        </div>

        {errors && (
          <div className='rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm'>
            <p className='font-medium text-destructive'>
              Can&apos;t import “{errors.file}”. Fix the file and choose it again:
            </p>
            <ul className='mt-2 flex flex-col gap-1'>
              {errors.messages.map((message) => (
                <li key={message} className='flex items-start gap-1.5 text-destructive'>
                  <AlertCircle className='mt-0.5 h-4 w-4 shrink-0' /> {message}
                </li>
              ))}
            </ul>
          </div>
        )}

        <details className='text-sm' open={errors != null}>
          <summary className='cursor-pointer font-medium'>Column guide</summary>
          <p className='mt-2 text-muted-foreground'>
            One row per question, these column names exactly (any order). Download CSV on any form,
            or the template, gives a file in this format.
          </p>
          <dl className='mt-2 flex flex-col gap-2'>
            {COLUMN_GUIDE.map(({ column, help }) => (
              <div key={column}>
                <dt className='font-mono text-xs font-semibold'>{column}</dt>
                <dd className='text-muted-foreground'>{help}</dd>
              </div>
            ))}
          </dl>
        </details>
      </DialogContent>
    </Dialog>
  );
}
