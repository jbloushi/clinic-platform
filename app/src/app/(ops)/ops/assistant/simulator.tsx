'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

type Turn = { role: 'patient' | 'assistant'; text: string; at: string };
type View = { history: Turn[]; stage: string; handedOver: boolean; language: string };

const SAMPLES = [
  { label: 'أبي موعد باجر الصبح', text: 'أبي موعد باجر الصبح' },
  { label: 'ابغى دكتور عمر الأحد', text: 'ابغى موعد عند دكتور عمر الأحد' },
  { label: 'I need an appointment tomorrow', text: 'Hi, I need an appointment tomorrow morning' },
  { label: 'شنو مواعيدي', text: 'شنو مواعيدي' },
  { label: 'ألغي موعدي', text: 'ألغي موعدي' },
  { label: 'أبي أكلم موظف', text: 'أبي أكلم موظف' },
];

export function Simulator({ canReset }: { canReset: boolean }) {
  const [mobile, setMobile] = useState('9990 0001');
  const [text, setText] = useState('');
  const [view, setView] = useState<View | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const bottom = useRef<HTMLDivElement>(null);

  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [view]);

  async function call(body: Record<string, unknown>) {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/assistant/simulate', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ mobile, ...body }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return setError(data.error === 'invalid_mobile' ? 'Enter a valid Kuwaiti mobile, e.g. 9990 0001.' : 'Something went wrong.');
      setView(data);
    } finally {
      setBusy(false);
    }
  }

  async function send(message: string) {
    if (!message.trim()) return;
    setText('');
    // Show the patient's line straight away.
    setView((v) => ({ history: [...(v?.history ?? []), { role: 'patient', text: message, at: new Date().toISOString() }], stage: v?.stage ?? 'idle', handedOver: v?.handedOver ?? false, language: v?.language ?? 'ar' }));
    await call({ text: message });
  }

  async function load() {
    const res = await fetch(`/api/assistant/simulate?mobile=${encodeURIComponent(mobile)}`);
    if (res.ok) setView(await res.json());
  }

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_280px]">
      <div className="flex h-[520px] flex-col overflow-hidden rounded-lg border bg-[#efeae2]">
        <div className="flex items-center justify-between border-b bg-card px-3 py-2 text-sm">
          <div className="flex items-center gap-2">
            <Input className="h-8 w-36" value={mobile} onChange={(e) => setMobile(e.target.value)} onBlur={load} aria-label="Patient mobile" />
            {view && <span className="text-xs text-muted-foreground">{view.handedOver ? 'handed to a person' : `step: ${view.stage.replace(/_/g, ' ')}`}</span>}
          </div>
          {canReset && (
            <Button variant="ghost" size="sm" onClick={() => call({ reset: true })} disabled={busy}>
              Start over
            </Button>
          )}
        </div>
        <div className="flex-1 space-y-2 overflow-y-auto p-3" aria-live="polite">
          {(view?.history ?? []).length === 0 && <p className="pt-10 text-center text-sm text-muted-foreground">Say hello, or tap an example →</p>}
          {(view?.history ?? []).map((t, i) => (
            <div key={i} className={cn('flex', t.role === 'patient' ? 'justify-end' : 'justify-start')}>
              <p dir="auto" className={cn('max-w-[85%] whitespace-pre-line rounded-lg px-3 py-2 text-sm leading-relaxed shadow-sm', t.role === 'patient' ? 'bg-[#d9fdd3]' : 'bg-white')}>
                {t.text}
              </p>
            </div>
          ))}
          {busy && <p className="text-xs text-muted-foreground">…</p>}
          <div ref={bottom} />
        </div>
        {error && <p className="px-3 pb-1 text-xs text-red-600">{error}</p>}
        <form
          className="flex gap-2 border-t bg-card p-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send(text);
          }}
        >
          <Input dir="auto" value={text} onChange={(e) => setText(e.target.value)} placeholder="Type as the patient…" aria-label="Message" disabled={busy} />
          <Button type="submit" disabled={busy || !text.trim()}>
            Send
          </Button>
        </form>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Examples</p>
        {SAMPLES.map((s) => (
          <button key={s.text} type="button" onClick={() => send(s.text)} disabled={busy} className="block w-full rounded-md border bg-card px-3 py-2 text-start text-sm hover:bg-muted disabled:opacity-60" dir="auto">
            {s.label}
          </button>
        ))}
        <p className="pt-2 text-xs text-muted-foreground">Answer with a number to pick from a list, or “نعم” / “yes” to confirm.</p>
      </div>
    </div>
  );
}
