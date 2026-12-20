import { PageHeader } from '@/components/domain/page-header';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import { encryptionConfigured } from '@/lib/crypto';
import { googleConfigured } from '@/lib/calendar/google';
import { publicView, resolveSpecialist } from '@/lib/calendar/access';
import { CalendarConnect } from './calendar-connect';

export const dynamic = 'force-dynamic';

const MESSAGES: Record<string, { tone: 'ok' | 'error'; text: string }> = {
  'connected=google': { tone: 'ok', text: 'Google Calendar connected. Your upcoming appointments are being added now.' },
  'error=google_denied': { tone: 'error', text: 'Google access was not granted, so nothing was connected.' },
  'error=google_failed': { tone: 'error', text: 'Google sign-in did not complete. Please try again.' },
  'error=google_not_configured': { tone: 'error', text: 'Google sign-in is not set up for this clinic yet. Ask your administrator, or connect an Apple calendar instead.' },
  'error=not_linked': { tone: 'error', text: 'Your account is not linked to a doctor profile yet. Ask an administrator to link it in Users.' },
};

export default async function DoctorCalendarPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const staff = await requireStaff(['doctor', 'admin']);
  const q = await searchParams;
  const specialist = resolveSpecialist(staff, q.doctor);

  const flash = q.connected ? MESSAGES[`connected=${q.connected}`] : q.error ? MESSAGES[`error=${q.error}`] : undefined;
  const [rows, doctor] = specialist
    ? await Promise.all([
        prisma.calendarConnection.findMany({ where: { specialistOpenemrUuid: specialist }, orderBy: { createdAt: 'asc' } }),
        getDataProvider().getPractitionerById(specialist).catch(() => null),
      ])
    : [[], null];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Calendar sync"
        description={doctor ? `Connect ${doctor.title} ${doctor.firstName} ${doctor.lastName}'s Google or Apple calendar so appointments appear there and personal commitments block patient bookings.` : 'Connect your Google or Apple calendar so appointments appear there and your personal commitments block patient bookings.'}
      />

      {flash && (
        <p role="status" className={flash.tone === 'ok' ? 'rounded-md border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800' : 'rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-700'}>
          {flash.text}
        </p>
      )}

      {!specialist ? (
        <Card>
          <CardContent className="pt-6 text-sm text-muted-foreground">
            {staff.role === 'admin' ? 'Open a doctor from Specialists and choose “Calendar sync” to manage their calendars.' : 'Your account is not linked to a doctor profile yet. Ask an administrator to link it in Users.'}
          </CardContent>
        </Card>
      ) : !encryptionConfigured() ? (
        <Card>
          <CardContent className="pt-6 text-sm text-red-700">Calendar sync needs CALENDAR_TOKEN_ENCRYPTION_KEY to be set on the server before calendars can be connected.</CardContent>
        </Card>
      ) : (
        <>
          <Card>
            <CardHeader>
              <CardTitle className="text-base">What is shared</CardTitle>
            </CardHeader>
            <CardContent className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <p className="font-medium">Into your calendar</p>
                <p className="mt-1 text-muted-foreground">Each confirmed appointment is added with its time, service, branch and booking reference. Patient names and medical details are never written to your calendar. Cancelled or moved appointments are removed.</p>
              </div>
              <div>
                <p className="font-medium">From your calendar</p>
                <p className="mt-1 text-muted-foreground">Only the times you are busy. Titles, guests and notes are never read or stored. Patients cannot book those times, and you can switch this off at any time.</p>
              </div>
            </CardContent>
          </Card>

          <CalendarConnect specialist={specialist} isAdmin={staff.role === 'admin'} googleReady={googleConfigured()} initial={rows.map(publicView)} />
        </>
      )}
    </div>
  );
}
