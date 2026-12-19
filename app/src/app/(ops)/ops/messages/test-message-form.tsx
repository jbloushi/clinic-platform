'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function TestMessageForm() {
  const router = useRouter();
  const [mobile, setMobile] = useState('');
  const [language, setLanguage] = useState<'ar' | 'en'>('ar');
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    setSending(true);
    setResult(null);
    try {
      const res = await fetch('/api/messaging/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mobile, language }),
      });
      const data = await res.json().catch(() => ({}));
      setResult(
        res.ok
          ? { ok: true, text: 'Sent — check WhatsApp (or the list below in mock mode).' }
          : { ok: false, text: data.error === 'invalid_mobile' ? 'That mobile number is not valid.' : `Failed: ${data.error ?? 'unknown error'}` },
      );
      router.refresh();
    } finally {
      setSending(false);
    }
  }

  return (
    <form onSubmit={send} className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor="test-mobile">Mobile</Label>
        <Input id="test-mobile" type="tel" placeholder="5000 1234" value={mobile} onChange={(e) => setMobile(e.target.value)} />
      </div>
      <div className="flex items-center gap-3 text-sm">
        <label className="flex items-center gap-1.5">
          <input type="radio" name="lang" checked={language === 'ar'} onChange={() => setLanguage('ar')} /> العربية
        </label>
        <label className="flex items-center gap-1.5">
          <input type="radio" name="lang" checked={language === 'en'} onChange={() => setLanguage('en')} /> English
        </label>
      </div>
      <Button type="submit" size="sm" disabled={sending || mobile.length < 8}>
        {sending ? 'Sending…' : 'Send test message'}
      </Button>
      {result && <p className={result.ok ? 'text-sm text-emerald-700' : 'text-sm text-red-600'}>{result.text}</p>}
    </form>
  );
}
