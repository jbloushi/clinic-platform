'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';

const ERRORS: Record<string, string> = {
  too_large: 'That file is over 10 MB.',
  unsupported_type: 'Only PDF, JPEG and PNG files can be uploaded.',
  empty: 'That file is empty.',
  file_required: 'Choose a file first.',
  forbidden: 'You are not treating this patient.',
};

/** Add a PDF / JPEG / PNG (letter, lab result, scan) to the patient's chart. */
export function DocumentUpload({ patientId }: { patientId: string }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Letter');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const file = fileRef.current?.files?.[0];
    if (!file) return setError(ERRORS.file_required);
    setBusy(true);
    setError(null);
    try {
      const body = new FormData();
      body.set('file', file);
      body.set('title', title);
      body.set('category', category);
      const res = await fetch(`/api/patients/${patientId}/documents`, { method: 'POST', body });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        return setError(ERRORS[data.error] ?? 'Could not upload the document.');
      }
      setTitle('');
      if (fileRef.current) fileRef.current.value = '';
      router.refresh();
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="flex flex-wrap items-end gap-3 text-sm">
      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">File (PDF, JPEG, PNG · max 10 MB)</span>
        <input ref={fileRef} type="file" accept="application/pdf,image/jpeg,image/png" required className="text-sm" />
      </label>
      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">Title</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} className="h-9 rounded-md border bg-background px-2" placeholder="e.g. Endoscopy report" />
      </label>
      <label className="grid gap-1">
        <span className="text-xs text-muted-foreground">Category</span>
        <select value={category} onChange={(e) => setCategory(e.target.value)} className="h-9 rounded-md border bg-background px-2">
          {['Letter', 'Lab result', 'Imaging', 'Consent', 'Other'].map((c) => <option key={c}>{c}</option>)}
        </select>
      </label>
      <Button type="submit" size="sm" disabled={busy}>{busy ? 'Uploading…' : 'Upload'}</Button>
      {error && <p role="alert" className="w-full text-xs text-red-600">{error}</p>}
    </form>
  );
}
