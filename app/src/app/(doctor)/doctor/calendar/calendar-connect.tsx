'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

type Connection = { id: string; provider: string; accountLabel: string; calendarName: string | null; status: string; syncOutbound: boolean; syncInbound: boolean; lastSyncAt: string | null; lastError: string | null };
type Found = { url: string; name: string };

const PROVIDER_LABEL: Record<string, string> = { google: 'Google Calendar', icloud: 'Apple (iCloud) Calendar', caldav: 'CalDAV calendar' };

const when = (iso: string | null) => (iso ? new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kuwait', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso)) : 'not yet');

export function CalendarConnect({ specialist, isAdmin, googleReady, initial }: { specialist: string; isAdmin: boolean; googleReady: boolean; initial: Connection[] }) {
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);
  const doctorQuery = isAdmin ? `?doctor=${encodeURIComponent(specialist)}` : '';

  async function act(id: string, init: RequestInit) {
    setBusyId(id);
    try {
      await fetch(`/api/calendar/connections/${id}`, { headers: { 'Content-Type': 'application/json' }, ...init });
      router.refresh();
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Connected calendars</CardTitle>
        </CardHeader>
        <CardContent>
          {initial.length === 0 ? (
            <p className="rounded-md border border-dashed p-6 text-center text-sm text-muted-foreground">No calendar connected yet. Add one below.</p>
          ) : (
            <ul className="divide-y">
              {initial.map((c) => (
                <li key={c.id} className="space-y-3 py-4 first:pt-0 last:pb-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium">{PROVIDER_LABEL[c.provider] ?? c.provider}</span>
                    <span className="text-sm text-muted-foreground">{c.accountLabel}</span>
                    <Badge variant={c.status === 'active' ? 'default' : 'destructive'}>{c.status === 'active' ? 'Connected' : 'Needs attention'}</Badge>
                    <span className="ms-auto text-xs text-muted-foreground">Last synced {when(c.lastSyncAt)}</span>
                  </div>
                  {c.calendarName && c.calendarName !== c.accountLabel && <p className="text-xs text-muted-foreground">Calendar: {c.calendarName}</p>}
                  {c.lastError && (
                    <p role="alert" className="rounded-md bg-red-50 p-2 text-xs text-red-700">
                      {c.lastError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4" checked={c.syncOutbound} disabled={busyId === c.id} onChange={(e) => act(c.id, { method: 'PATCH', body: JSON.stringify({ syncOutbound: e.target.checked }) })} />
                      Add clinic appointments to this calendar
                    </label>
                    <label className="flex items-center gap-2">
                      <input type="checkbox" className="h-4 w-4" checked={c.syncInbound} disabled={busyId === c.id} onChange={(e) => act(c.id, { method: 'PATCH', body: JSON.stringify({ syncInbound: e.target.checked }) })} />
                      Block times when I’m busy here
                    </label>
                    <span className="ms-auto flex gap-2">
                      <Button variant="outline" size="sm" disabled={busyId === c.id || c.status !== 'active'} onClick={() => act(c.id, { method: 'PATCH', body: JSON.stringify({ syncNow: true }) })}>
                        {busyId === c.id ? 'Working…' : 'Sync now'}
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === c.id}
                        onClick={() => {
                          if (window.confirm('Disconnect this calendar? Clinic appointments will be removed from it and its busy times will stop blocking bookings.')) void act(c.id, { method: 'DELETE' });
                        }}
                      >
                        Disconnect
                      </Button>
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Google Calendar</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <p className="text-muted-foreground">Sign in with Google and allow the clinic to add appointments and see when you’re busy. You can remove access at any time from your Google account.</p>
            {googleReady ? (
              <a href={`/api/calendar/google/connect${doctorQuery}`} className="inline-flex h-10 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                Connect Google Calendar
              </a>
            ) : (
              <p className="rounded-md bg-muted p-3 text-xs text-muted-foreground">Google sign-in isn’t set up for this clinic yet (administrator: add the Google client ID and secret in the server settings). Apple calendars can be connected now.</p>
            )}
          </CardContent>
        </Card>

        <CalDavForm kind="icloud" specialist={specialist} isAdmin={isAdmin} onDone={() => router.refresh()} />
      </div>

      <details className="rounded-lg border bg-card p-4">
        <summary className="cursor-pointer text-sm font-medium">Another calendar service (CalDAV)</summary>
        <div className="mt-4 max-w-xl">
          <CalDavForm kind="caldav" specialist={specialist} isAdmin={isAdmin} onDone={() => router.refresh()} bare />
        </div>
      </details>
    </div>
  );
}

function CalDavForm({ kind, specialist, isAdmin, onDone, bare }: { kind: 'icloud' | 'caldav'; specialist: string; isAdmin: boolean; onDone: () => void; bare?: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [serverUrl, setServerUrl] = useState('');
  const [calendars, setCalendars] = useState<Found[] | null>(null);
  const [calendarUrl, setCalendarUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const icloud = kind === 'icloud';

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/calendar/caldav', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: kind, username, password, serverUrl: icloud ? undefined : serverUrl, calendarUrl: calendars ? calendarUrl : undefined, doctor: isAdmin ? specialist : undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message ?? (data.error === 'no_calendars' ? 'No calendars were found on that account.' : 'Could not connect. Please check the details and try again.'));
        return;
      }
      if (data.step === 'choose') {
        setCalendars(data.calendars);
        setCalendarUrl(data.calendars[0]?.url ?? '');
        return;
      }
      setPassword('');
      setCalendars(null);
      onDone();
    } finally {
      setBusy(false);
    }
  }

  const form = (
    <form onSubmit={submit} className="space-y-3 text-sm">
      {!icloud && (
        <div className="space-y-1.5">
          <Label htmlFor={`${kind}-server`}>Server address</Label>
          <Input id={`${kind}-server`} placeholder="https://caldav.example.com/" value={serverUrl} onChange={(e) => setServerUrl(e.target.value)} required disabled={calendars !== null} />
        </div>
      )}
      <div className="space-y-1.5">
        <Label htmlFor={`${kind}-user`}>{icloud ? 'Apple ID (email)' : 'Username'}</Label>
        <Input id={`${kind}-user`} type={icloud ? 'email' : 'text'} autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required disabled={calendars !== null} />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor={`${kind}-pass`}>{icloud ? 'App-specific password' : 'Password'}</Label>
        <Input id={`${kind}-pass`} type="password" autoComplete="off" value={password} onChange={(e) => setPassword(e.target.value)} required disabled={calendars !== null} />
        {icloud && <p className="text-xs text-muted-foreground">Not your Apple ID password. Create one at appleid.apple.com → Sign-In and Security → App-Specific Passwords → “+”, and paste it here. It’s stored encrypted and used only for this calendar.</p>}
      </div>
      {calendars && (
        <div className="space-y-1.5">
          <Label htmlFor={`${kind}-cal`}>Which calendar?</Label>
          <select id={`${kind}-cal`} className="h-10 w-full rounded-md border bg-card px-2" value={calendarUrl} onChange={(e) => setCalendarUrl(e.target.value)}>
            {calendars.map((c) => (
              <option key={c.url} value={c.url}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}
      {error && (
        <p role="alert" className="rounded-md bg-red-50 p-2 text-xs text-red-700">
          {error}
        </p>
      )}
      <div className="flex gap-2">
        <Button type="submit" disabled={busy}>
          {busy ? 'Checking…' : calendars ? 'Connect this calendar' : 'Continue'}
        </Button>
        {calendars && (
          <Button type="button" variant="ghost" onClick={() => setCalendars(null)}>
            Back
          </Button>
        )}
      </div>
    </form>
  );

  if (bare) return form;
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Apple (iCloud) Calendar</CardTitle>
      </CardHeader>
      <CardContent>{form}</CardContent>
    </Card>
  );
}
