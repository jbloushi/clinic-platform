import Link from 'next/link';
import { redirect } from 'next/navigation';
import { Building2, ChevronRight } from 'lucide-react';
import { BookShell } from '@/components/domain/book-shell';
import { getDataProvider } from '@/lib/data';
import { getEligibleServicesForSpecialist } from '@/lib/data/service-catalog';
import { getBranchBySlug, listBranches } from '@/lib/data/reference-repo';
import { getT } from '@/lib/i18n/server';
import { doctorFullName, specialtyLabel } from '@/lib/specialist-meta';
import { StartHold } from './start-hold';
import { listPractitionerOfferings } from '@/lib/data/offering-repo';
import { formatPrice } from '@/lib/utils';

export const dynamic = 'force-dynamic';

/**
 * Narrow "practitioner + a slot already chosen elsewhere → confirm & pay"
 * endpoint. This used to also be the general booking ENTRY POINT (branch →
 * service/doctor search), which is why it grew a `service`-without-`branch`
 * redirect into `/book/service` that could loop forever whenever a link
 * carried a service but no branch (every "Book" CTA on a service/department
 * page did exactly that). That entry-point role now belongs to `/book/v2`
 * exclusively — this route no longer has any redirect that can point back at
 * itself or at a page that redirects back here, so a loop is structurally
 * impossible: every path below is a single hop to a terminal page.
 *
 * Reached only from: `/doctors/[id]`'s in-page slot picker (practitionerId +
 * start + end, already carrying its own branch/service) and the consult
 * workspace's follow-up link (followUpFrom + practitionerId, no slot yet).
 * Anything else — including old bookmarked links from before this route was
 * narrowed — lands on `/book/v2` to start a fresh search.
 */
export default async function BookPage({
  searchParams,
}: {
  searchParams: Promise<{
    practitionerId?: string;
    serviceId?: string;
    branch?: string;
    start?: string;
    end?: string;
    followUpFrom?: string;
  }>;
}) {
  const { practitionerId, serviceId, branch, start, end, followUpFrom } = await searchParams;
  const { t, locale } = await getT();
  const selectedBranch = branch ? await getBranchBySlug(branch) : null;
  const branchName = selectedBranch
    ? locale === 'ar'
      ? selectedBranch.nameAr
      : selectedBranch.nameEn
    : undefined;

  // A follow-up continues with the specialist who asked for it, so it goes
  // straight to their calendar rather than back through service search.
  if (followUpFrom && practitionerId && (!start || !end)) {
    const params = new URLSearchParams({ followUpFrom });
    if (serviceId) params.set('serviceId', serviceId);
    if (branch) params.set('branch', branch);
    redirect(`/doctors/${encodeURIComponent(practitionerId)}?${params}#booking`);
  }

  // Not a practitioner+slot confirmation — nothing left for this route to do.
  if (!practitionerId || !start || !end) {
    const params = new URLSearchParams();
    if (branch) params.set('branch', branch);
    redirect(`/book/v2${params.size ? `?${params}` : ''}`);
  }

  // Branch is decided before the visit is committed, not after. A slot chosen
  // from a doctor profile arrives here without one, so ask for it now rather
  // than letting the booking complete with an unknown location.
  if (!selectedBranch) {
    const currentParams = new URLSearchParams();
    if (practitionerId) currentParams.set('practitionerId', practitionerId);
    if (serviceId) currentParams.set('serviceId', serviceId);
    if (followUpFrom) currentParams.set('followUpFrom', followUpFrom);
    currentParams.set('start', start);
    currentParams.set('end', end);

    return (
      <BookShell
        backHref={`/doctors/${practitionerId}#booking`}
        backLabel={t('direct.changeSlot')}
        title={t('direct.whichBranch')}
        description={t('direct.whichBranchDesc')}
      >
        <BranchPicker baseParams={currentParams.toString()} locale={locale} />
      </BookShell>
    );
  }

  // Which service(s) this doctor offers at this branch. The offering also
  // names the department the booking engine needs.
  const offerings = await listPractitionerOfferings({
    branchId: selectedBranch.id,
    specialistOpenemrUuid: practitionerId,
    allowPatientChoice: true,
    activeOnly: true,
    publishedOnly: true,
  });
  const slotHref = `/doctors/${practitionerId}?branch=${selectedBranch.slug}#booking`;
  const chosen = serviceId ? offerings.find((o) => o.serviceId === serviceId) : offerings.length === 1 ? offerings[0] : undefined;

  if (offerings.length === 0 || (serviceId && !chosen)) {
    return (
      <BookShell backHref={slotHref} backLabel={t('direct.changeSlot')} title={t('direct.noOffering')} description={t('direct.noOfferingDesc')}>
        <Link href="/book/v2" className="text-[13px] font-semibold text-primary hover:underline">
          {t('direct.findAnother')}
        </Link>
      </BookShell>
    );
  }

  // Several services and none chosen yet: ask, keeping the time the patient picked.
  if (!chosen) {
    const base = new URLSearchParams({ practitionerId, start, end, branch: selectedBranch.slug });
    if (followUpFrom) base.set('followUpFrom', followUpFrom);
    const seen = new Set<string>();
    return (
      <BookShell backHref={slotHref} backLabel={t('direct.changeSlot')} title={t('direct.chooseService')} description={t('direct.chooseServiceDesc')}>
        <ul className="space-y-2.5">
          {offerings
            .filter((o) => (seen.has(o.serviceId) ? false : (seen.add(o.serviceId), true)))
            .map((o) => (
              <li key={o.serviceId}>
                <Link
                  href={`/book?${base}&serviceId=${o.serviceId}`}
                  className="press-scale flex min-h-[56px] w-full items-center justify-between gap-3 rounded-card border bg-surface p-4 hover:border-primary"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[14px] font-semibold">
                      {(locale === 'ar' ? o.service.nameAr : null) ?? o.service.name}
                    </span>
                    <span className="block text-[12px] text-muted-foreground">
                      {t('common.minutes', { n: o.service.durationMinutes })}
                    </span>
                  </span>
                  <span className="shrink-0 text-[13px] font-semibold tabular-nums">
                    {formatPrice(o.service.priceMinor, o.service.currency, locale)}
                  </span>
                </Link>
              </li>
            ))}
        </ul>
      </BookShell>
    );
  }

  return (
    <BookShell backHref={slotHref} backLabel={t('direct.changeSlot')} title={t('direct.starting')}>
      <StartHold
        serviceId={chosen.serviceId}
        departmentId={chosen.departmentId}
        branchId={selectedBranch.id}
        branchSlug={selectedBranch.slug}
        practitionerId={practitionerId}
        start={start}
        end={end}
        followUpFromBookingId={followUpFrom}
        backHref={slotHref}
      />
    </BookShell>
  );
}

/**
 * Branch picker for a slot that already has a time but no location. Plain links
 * rather than client state — the choice is a navigation, and rendering it on the
 * server keeps this step out of the client bundle.
 */
async function BranchPicker({ baseParams, locale }: { baseParams: string; locale: 'en' | 'ar' }) {
  const branches = await listBranches({ publishedOnly: true });

  return (
    <ul className="space-y-2.5">
      {branches.map((branch) => (
        <li key={branch.id}>
          <Link
            href={`/book?${baseParams}&branch=${branch.slug}`}
            className="press-scale flex min-h-[64px] w-full items-center gap-3.5 rounded-card border bg-surface p-4 hover:border-primary"
          >
            <span
              aria-hidden
              className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[11px] bg-tint-teal text-primary"
            >
              <Building2 className="h-[18px] w-[18px]" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] font-semibold">
                {locale === 'ar' ? branch.nameAr : branch.nameEn}
              </span>
              <span className="block truncate text-[12px] text-muted-foreground">
                {locale === 'ar' ? branch.areaAr : branch.areaEn}
              </span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-primary rtl:rotate-180" aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
