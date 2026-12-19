import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';
import type { Locale } from '@/lib/i18n';
import { doctorFullName } from '@/lib/specialist-meta';

type HoldLike = {
  branchId: string | null;
  serviceId: string;
  practitionerOpenemrId: string;
  branchNameSnapshot: string | null;
  serviceNameSnapshot: string | null;
  practitionerNameSnapshot: string | null;
};

/**
 * Names to show for a booking. The hold keeps English snapshots (so a booking
 * still reads correctly if a service is renamed later); for Arabic readers we
 * swap in the live Arabic names, and fall back to the snapshot when there is
 * none.
 */
export async function holdLabels(hold: HoldLike, locale: Locale) {
  const snapshot = {
    doctor: hold.practitionerNameSnapshot ?? undefined,
    branch: hold.branchNameSnapshot ?? undefined,
    service: hold.serviceNameSnapshot ?? undefined,
  };
  if (locale !== 'ar') return snapshot;

  const [branch, service, doctor] = await Promise.all([
    hold.branchId ? prisma.branch.findUnique({ where: { id: hold.branchId } }).catch(() => null) : null,
    prisma.service.findUnique({ where: { id: hold.serviceId } }).catch(() => null),
    getDataProvider().getPractitionerById(hold.practitionerOpenemrId).catch(() => null),
  ]);
  return {
    doctor: doctor ? doctorFullName(doctor, 'ar') : snapshot.doctor,
    branch: branch?.nameAr || snapshot.branch,
    service: service?.nameAr || snapshot.service,
  };
}
