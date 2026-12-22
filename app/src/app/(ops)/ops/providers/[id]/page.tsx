import Link from 'next/link';
import { ConfirmToggle } from '@/components/domain/confirm-toggle';
import { revalidatePath } from 'next/cache';
import { notFound } from 'next/navigation';
import { ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { PageHeader } from '@/components/domain/page-header';
import { getDataProvider } from '@/lib/data';
import { requireStaff } from '@/lib/auth/guards';
import { prisma } from '@/lib/db';
import { getServicesForSpecialist, listServices } from '@/lib/data/platform-repo';
import { listAvailabilityRules } from '@/lib/data/availability-repo';
import { AvailabilityEditor } from './availability-editor';
import { TimeOffManager } from '@/components/domain/time-off-manager';
import { listTimeOff } from '@/lib/data/time-off';
import { clinicTodayKey } from '@/lib/clinic-time';
import { EditDetailsForm } from './edit-details-form';
import { getPractitionerMobile } from '@/lib/data/practitioner-contact';
import { ServicesEditor } from './services-editor';
import { TravelBufferEditor } from './travel-buffer-editor';

export const dynamic = 'force-dynamic';

export default async function ProviderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Everything on this page edits a specialist, and every edit is admin-only.
  await requireStaff(['admin']);
  const dp = getDataProvider();
  const provider = await dp.getPractitionerById(id);
  if (!provider) notFound();

  const timeOff = await listTimeOff(id, clinicTodayKey());
  const [availability, allServices, assignedServiceIds, travelBufferOverride, assignmentSettings, calendars] = await Promise.all([
    listAvailabilityRules(id),
    listServices(),
    getServicesForSpecialist(id),
    prisma.practitionerTravelBuffer.findUnique({ where: { specialistId: id } }),
    prisma.assignmentSettings.upsert({ where: { id: 'singleton' }, create: {}, update: {} }),
    prisma.calendarConnection.findMany({ where: { specialistId: id }, select: { provider: true, accountLabel: true, status: true, lastSyncAt: true, lastError: true } }),
  ]);

  async function toggleActive() {
    'use server';
    await requireStaff(['admin']);
    await getDataProvider().setPractitionerActive(id, !provider!.active);
    revalidatePath(`/ops/providers/${id}`);
    revalidatePath('/ops/providers');
  }

  return (
    <div className="space-y-6">
      <Button variant="ghost" size="sm" asChild className="w-fit">
        <Link href="/ops/providers">
          <ChevronLeft className="h-4 w-4" /> Back to specialists
        </Link>
      </Button>
      <PageHeader
        title={`${provider.title} ${provider.firstName} ${provider.lastName}`}
        description={provider.specialty}
        actions={
          <div className="flex items-center gap-2">
            {provider.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Inactive</Badge>}
            <ConfirmToggle
              action={toggleActive}
              variant="outline"
              label={provider.active ? 'Deactivate' : 'Activate'}
              confirm={provider.active}
              title={`Deactivate ${provider.title} ${provider.firstName} ${provider.lastName}?`}
              description="This specialist will no longer be offered for new bookings. Existing appointments are not cancelled. You can activate them again at any time."
              confirmLabel="Deactivate"
            />
          </div>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Details</CardTitle>
        </CardHeader>
        <CardContent>
          <EditDetailsForm practitioner={provider} initialMobile={(await getPractitionerMobile(id)) ?? ''} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Weekly availability</CardTitle>
        </CardHeader>
        <CardContent>
          <AvailabilityEditor providerId={id} initial={availability} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Time off</CardTitle>
        </CardHeader>
        <CardContent>
          <TimeOffManager specialistId={id} initial={timeOff} today={clinicTodayKey()} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Services offered</CardTitle>
        </CardHeader>
        <CardContent>
          <ServicesEditor
            practitionerId={id}
            allServices={allServices.map((s) => ({ id: s.id, name: s.name }))}
            selectedIds={assignedServiceIds}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Calendar sync</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 text-sm">
          {calendars.length === 0 ? (
            <p className="text-muted-foreground">No external calendar is connected for this doctor.</p>
          ) : (
            <ul className="space-y-1.5">
              {calendars.map((c) => (
                <li key={`${c.provider}-${c.accountLabel}`} className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{c.provider === 'google' ? 'Google' : c.provider === 'icloud' ? 'Apple (iCloud)' : 'CalDAV'}</span>
                  <span className="text-muted-foreground">{c.accountLabel}</span>
                  <Badge variant={c.status === 'active' ? 'default' : 'destructive'}>{c.status === 'active' ? 'Connected' : 'Needs attention'}</Badge>
                  {c.lastError && <span className="text-xs text-red-600">{c.lastError.slice(0, 90)}</span>}
                </li>
              ))}
            </ul>
          )}
          <Button asChild variant="outline" size="sm">
            <Link href={`/doctor/calendar?doctor=${encodeURIComponent(id)}`}>Manage this doctor&apos;s calendars</Link>
          </Button>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cross-branch travel buffer</CardTitle>
        </CardHeader>
        <CardContent>
          <TravelBufferEditor
            providerId={id}
            clinicDefault={assignmentSettings.crossBranchBufferMinutes}
            initialOverride={travelBufferOverride?.bufferMinutes ?? null}
          />
        </CardContent>
      </Card>
    </div>
  );
}
