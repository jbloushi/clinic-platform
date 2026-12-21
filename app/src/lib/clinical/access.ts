import { prisma } from '@/lib/db';
import { getDataProvider } from '@/lib/data';

export type ChartAction =
  | 'view_chart'
  | 'view_demographics'
  | 'edit_details'
  | 'sign_visit'
  | 'add_addendum'
  | 'edit_chart'
  | 'upload_document'
  | 'view_document'
  | 'merge_patients'
  | 'export_record'
  | 'access_denied';

type StaffLike = { id: string; role: string; firstName: string; lastName: string; practitionerId?: string | null };

/**
 * Record that a staff member touched a patient's chart. Awaited before the page
 * is built, and allowed to throw: a chart that cannot be logged is not shown.
 */
export async function logChartAccess(staff: StaffLike, patientId: string, action: ChartAction, detail?: string) {
  await prisma.chartAccessLog.create({
    data: {
      staffId: staff.id,
      staffName: `${staff.firstName} ${staff.lastName}`.trim(),
      role: staff.role,
      patientId,
      action,
      detail: detail?.slice(0, 255),
    },
  });
}

/**
 * May this staff member open this patient's clinical chart?
 *  - admin: yes (and it is logged);
 *  - doctor: only a patient they have a care relationship with — an appointment
 *    (past, today or booked) with them that wasn't cancelled;
 *  - everyone else: no (reception and finance work from demographics and bookings).
 */
export async function canOpenChart(staff: StaffLike, patientId: string): Promise<boolean> {
  if (staff.role === 'admin') return true;
  if (staff.role !== 'doctor' || !staff.practitionerId) return false;
  const appointments = await getDataProvider().getAppointments({ patientId });
  return appointments.some((a) => a.practitionerId === staff.practitionerId && a.status !== 'cancelled');
}

/** Check, and log the outcome either way. Returns whether the chart may be shown. */
export async function authorizeChart(staff: StaffLike, patientId: string, detail?: string): Promise<boolean> {
  const allowed = await canOpenChart(staff, patientId);
  await logChartAccess(staff, patientId, allowed ? 'view_chart' : 'access_denied', detail);
  return allowed;
}
