import type { Prisma } from '@prisma/client';
import { prisma } from '@/lib/db';
import { clinicDayKey, clinicDayRange } from '@/lib/clinic-time';
import { applyBookingWindow, applyHeldSlots } from '@/lib/booking/policy-slots';
import { applyExternalBusy } from '@/lib/calendar/busy';
import type { DataProvider } from '../provider';
import { listAvailabilityRules } from '../availability-repo';
import { getCrossBranchBufferRanges } from '../travel-buffer';
import { generateSlotsFromBooked } from '../slots';
import { getTimeOffRanges } from '../time-off';
import type {
  Appointment,
  AppointmentStatus,
  Encounter,
  Facility,
  MedicalHistory,
  Patient,
  Practitioner,
} from '../types';

/**
 * Data provider backed by the platform's own MariaDB (tables prefixed `Emr`).
 *
 * Same contract as the mock provider, so nothing above it changes:
 * patients, doctors, appointments and the clinical record live in this database
 * and availability, pricing and branches keep coming from the platform tables
 * they always have.
 */

const STATUSES: AppointmentStatus[] = ['draft', 'held', 'pending_payment', 'confirmed', 'checked_in', 'completed', 'cancelled', 'no_show'];
const toStatus = (value: string): AppointmentStatus => (STATUSES.includes(value as AppointmentStatus) ? (value as AppointmentStatus) : 'draft');

const isoDate = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : undefined);

type PatientRow = Prisma.EmrPatientGetPayload<object>;
function toPatient(row: PatientRow): Patient {
  return {
    id: row.id,
    mrn: String(row.mrn),
    firstName: row.firstName,
    lastName: row.lastName,
    mobile: row.mobile,
    email: row.email ?? undefined,
    dateOfBirth: isoDate(row.dateOfBirth),
    sex: (['male', 'female', 'other', 'unknown'].includes(row.sex) ? row.sex : 'unknown') as Patient['sex'],
    address: row.address ?? undefined,
    nationality: row.nationality ?? undefined,
    emergencyContactName: row.emergencyContactName ?? undefined,
    emergencyContactPhone: row.emergencyContactPhone ?? undefined,
    insuranceNote: row.insuranceNote ?? undefined,
    createdAt: row.createdAt.toISOString(),
  };
}

type PractitionerRow = Prisma.EmrPractitionerGetPayload<object>;
async function toPractitioner(row: PractitionerRow): Promise<Practitioner> {
  return {
    id: row.id,
    facilityId: row.facilityId != null ? String(row.facilityId) : undefined,
    firstName: row.firstName,
    lastName: row.lastName,
    title: row.title,
    specialty: row.specialty,
    role: row.role,
    bio: row.bio ?? undefined,
    photoUrl: row.photoUrl ?? undefined,
    consultationFeeMinor: await entryFee(row.id),
    currency: 'KWD',
    active: row.active,
    availability: await listAvailabilityRules(row.id),
  };
}

/** Lowest configured service price for the doctor — the "from" price on their card. 0 = none configured. */
async function entryFee(practitionerId: string): Promise<number> {
  try {
    const { getEligibleServicesForSpecialist } = await import('../service-catalog');
    const services = await getEligibleServicesForSpecialist(practitionerId);
    const prices = services.filter((s) => s.active && s.priceMinor > 0).map((s) => s.priceMinor);
    return prices.length > 0 ? Math.min(...prices) : 0;
  } catch {
    return 0;
  }
}

type FacilityRow = Prisma.EmrFacilityGetPayload<object>;
const toFacility = (row: FacilityRow): Facility => ({
  id: String(row.id),
  name: row.name,
  address: row.address ?? undefined,
  phone: row.phone ?? undefined,
  active: row.active,
});

type AppointmentRow = Prisma.EmrAppointmentGetPayload<{ include: { patient: true; practitioner: true } }>;
const APPOINTMENT_INCLUDE = { patient: true, practitioner: true } as const;
function toAppointment(row: AppointmentRow): Appointment {
  return {
    id: row.id,
    patientId: row.patientId,
    patientName: `${row.patient.firstName} ${row.patient.lastName}`.trim(),
    practitionerId: row.practitionerId,
    practitionerName: `${row.practitioner.title} ${row.practitioner.firstName} ${row.practitioner.lastName}`.trim(),
    start: row.startAt.toISOString(),
    end: row.endAt.toISOString(),
    status: toStatus(row.status),
    reason: row.reason ?? undefined,
  };
}

const asDate = (value?: string) => (value ? new Date(`${value.slice(0, 10)}T00:00:00.000Z`) : null);

/** Next medical record number. A concurrent insert that takes the same number is retried by the caller. */
async function nextMrn(tx: Prisma.TransactionClient | typeof prisma): Promise<number> {
  const top = await tx.emrPatient.aggregate({ _max: { mrn: true } });
  return (top._max.mrn ?? 1000) + 1;
}

export const databaseProvider: DataProvider = {
  // ---------------------------------------------------------------- patients
  async getPatients(query = {}) {
    const term = query.query?.trim();
    const where: Prisma.EmrPatientWhereInput = term
      ? {
          mergedIntoId: null,
          OR: [
            { firstName: { contains: term } },
            { lastName: { contains: term } },
            { mobile: { contains: term } },
            ...(/^\d+$/.test(term) ? [{ mrn: Number(term) }] : []),
            // "First Last" typed as one string
            ...(term.includes(' ')
              ? [{ AND: [{ firstName: { contains: term.split(/\s+/)[0] } }, { lastName: { contains: term.split(/\s+/).slice(1).join(' ') } }] }]
              : []),
          ],
        }
      : { mergedIntoId: null };
    const [rows, total] = await Promise.all([
      prisma.emrPatient.findMany({
        where,
        orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
        skip: query.offset ?? 0,
        take: query.limit ?? 50,
      }),
      prisma.emrPatient.count({ where }),
    ]);
    return { items: rows.map(toPatient), total };
  },

  async getPatientById(id) {
    const row = await prisma.emrPatient.findUnique({ where: { id } });
    return row ? toPatient(row) : null;
  },

  async createPatient(data) {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const row = await prisma.$transaction(async (tx) =>
          tx.emrPatient.create({
            data: {
              mrn: await nextMrn(tx),
              firstName: data.firstName,
              lastName: data.lastName,
              mobile: data.mobile ?? '',
              email: data.email,
              dateOfBirth: asDate(data.dateOfBirth),
              sex: data.sex ?? 'unknown',
              address: data.address,
            },
          }),
        );
        return toPatient(row);
      } catch (e: any) {
        if (e?.code === 'P2002' && attempt < 4) continue; // another patient took this MRN
        throw e;
      }
    }
    throw new Error('Could not assign a medical record number');
  },

  // ------------------------------------------------------------ practitioners
  async updatePatient(id, data) {
    const blank = (v: string | undefined) => (v === undefined ? undefined : v.trim() === '' ? null : v.trim());
    const row = await prisma.emrPatient.update({
      where: { id },
      data: {
        ...(data.firstName !== undefined && { firstName: data.firstName.trim() }),
        ...(data.lastName !== undefined && { lastName: data.lastName.trim() }),
        ...(data.mobile !== undefined && { mobile: data.mobile.trim() }),
        ...(data.sex !== undefined && { sex: data.sex }),
        ...(data.dateOfBirth !== undefined && { dateOfBirth: data.dateOfBirth ? asDate(data.dateOfBirth) : null }),
        email: blank(data.email),
        address: blank(data.address),
        nationality: blank(data.nationality),
        emergencyContactName: blank(data.emergencyContactName),
        emergencyContactPhone: blank(data.emergencyContactPhone),
        insuranceNote: blank(data.insuranceNote),
      },
    });
    return toPatient(row);
  },

  async getPractitioners(query = {}) {
    const rows = await prisma.emrPractitioner.findMany({
      where: {
        ...(query.activeOnly === false ? {} : { active: true }),
        ...(query.specialty ? { specialty: { contains: query.specialty } } : {}),
        ...(query.query
          ? { OR: [{ firstName: { contains: query.query } }, { lastName: { contains: query.query } }, { specialty: { contains: query.query } }] }
          : {}),
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
    });
    return Promise.all(rows.map(toPractitioner));
  },

  async getPractitionerById(id) {
    const row = await prisma.emrPractitioner.findUnique({ where: { id } });
    return row ? toPractitioner(row) : null;
  },

  async createPractitioner(data) {
    const row = await prisma.emrPractitioner.create({
      data: {
        firstName: data.firstName,
        lastName: data.lastName,
        title: data.title || 'Dr.',
        specialty: data.specialty ?? '',
        role: data.role || 'doctor',
        bio: data.bio,
        photoUrl: data.photoUrl,
        npi: data.npi,
        email: data.email,
        active: data.active ?? true,
        facilityId: data.facilityId ? Number(data.facilityId) : null,
      },
    });
    return toPractitioner(row);
  },

  async updatePractitioner(id, data) {
    const row = await prisma.emrPractitioner
      .update({
        where: { id },
        data: {
          firstName: data.firstName,
          lastName: data.lastName,
          title: data.title,
          specialty: data.specialty,
          bio: data.bio,
          npi: data.npi,
          ...('role' in data && data.role ? { role: data.role as string } : {}),
        },
      })
      .catch((e: any) => {
        if (e?.code === 'P2025') throw new Error(`Practitioner ${id} not found`);
        throw e;
      });
    return toPractitioner(row);
  },

  async setPractitionerActive(id, active) {
    await prisma.emrPractitioner.update({ where: { id }, data: { active } }).catch((e: any) => {
      if (e?.code === 'P2025') throw new Error('Practitioner not found');
      throw e;
    });
  },

  // --------------------------------------------------------------- facilities
  async getFacilities() {
    return (await prisma.emrFacility.findMany({ orderBy: { id: 'asc' } })).map(toFacility);
  },

  async getFacilityById(id) {
    const n = Number(id);
    if (!Number.isInteger(n)) return null;
    const row = await prisma.emrFacility.findUnique({ where: { id: n } });
    return row ? toFacility(row) : null;
  },

  async createFacility(data) {
    return toFacility(await prisma.emrFacility.create({ data: { name: data.name, address: data.address, phone: data.phone } }));
  },

  // --------------------------------------------------------------- scheduling
  async getAvailableSlots(practitionerId, from, to, slotMinutes, opts) {
    const practitioner = await prisma.emrPractitioner.findFirst({ where: { id: practitionerId, active: true }, select: { id: true } });
    if (!practitioner) return [];
    const range = clinicDayRange(from, to);
    const [rules, bufferRanges, appointments, timeOff] = await Promise.all([
      listAvailabilityRules(practitionerId, opts?.branchId),
      opts?.branchId ? getCrossBranchBufferRanges(practitionerId, opts.branchId, range.start, range.end) : Promise.resolve([]),
      prisma.emrAppointment.findMany({
        where: { practitionerId, status: { not: 'cancelled' }, startAt: { lt: range.end }, endAt: { gt: range.start } },
        select: { startAt: true, endAt: true },
      }),
      getTimeOffRanges(practitionerId, from, to),
    ]);
    const booked = appointments.map((a) => ({ start: a.startAt.getTime(), end: a.endAt.getTime() }));
    const generated = generateSlotsFromBooked(practitionerId, rules, from, to, [...booked, ...bufferRanges, ...timeOff], slotMinutes);
    return applyBookingWindow(await applyHeldSlots(await applyExternalBusy(generated, practitionerId)), opts);
  },

  async getAppointments(query = {}) {
    const where: Prisma.EmrAppointmentWhereInput = {
      ...(query.patientId ? { patientId: query.patientId } : {}),
      ...(query.practitionerId ? { practitionerId: query.practitionerId } : {}),
      ...(query.status?.length ? { status: { in: query.status } } : {}),
    };
    if (query.from || query.to) {
      const range = clinicDayRange(query.from ?? query.to!, query.to ?? query.from!);
      where.startAt = {
        ...(query.from ? { gte: range.start } : {}),
        ...(query.to ? { lt: range.end } : {}),
      };
    }
    const rows = await prisma.emrAppointment.findMany({ where, include: APPOINTMENT_INCLUDE, orderBy: { startAt: 'asc' } });
    return rows.map(toAppointment);
  },

  async getAppointmentById(id) {
    const row = await prisma.emrAppointment.findUnique({ where: { id }, include: APPOINTMENT_INCLUDE });
    return row ? toAppointment(row) : null;
  },

  async createAppointment(data) {
    const start = new Date(data.start);
    const end = new Date(data.end);
    if (!(end > start)) throw new Error('Appointment end must be after its start');
    const facilityId = data.facilityId != null && Number.isInteger(Number(data.facilityId)) ? Number(data.facilityId) : null;

    const row = await prisma.$transaction(async (tx) => {
      const [patient, practitioner] = await Promise.all([
        tx.emrPatient.findUnique({ where: { id: data.patientId }, select: { id: true } }),
        tx.emrPractitioner.findUnique({ where: { id: data.practitionerId }, select: { id: true } }),
      ]);
      if (!patient || !practitioner) throw new Error('Patient or practitioner not found');
      const clash = await tx.emrAppointment.findFirst({
        where: { practitionerId: data.practitionerId, status: { not: 'cancelled' }, startAt: { lt: end }, endAt: { gt: start } },
        select: { id: true },
      });
      if (clash) throw new Error('Appointment slot is no longer available');
      return tx.emrAppointment.create({
        data: {
          patientId: data.patientId,
          practitionerId: data.practitionerId,
          facilityId,
          startAt: start,
          endAt: end,
          status: data.status ?? 'confirmed',
          reason: data.reason,
        },
        include: APPOINTMENT_INCLUDE,
      });
    });
    return toAppointment(row);
  },

  async updateAppointmentStatus(id, status) {
    const row = await prisma.emrAppointment
      .update({ where: { id }, data: { status }, include: APPOINTMENT_INCLUDE })
      .catch((e: any) => {
        if (e?.code === 'P2025') throw new Error('Appointment not found');
        throw e;
      });
    return toAppointment(row);
  },

  // ----------------------------------------------------------------- clinical
  async getEncounters({ patientId, practitionerId, id }) {
    const rows = await prisma.emrEncounter.findMany({
      where: { ...(id ? { id } : {}), ...(patientId ? { patientId } : {}), ...(practitionerId ? { practitionerId } : {}) },
      orderBy: { occurredAt: 'desc' },
      take: 200,
      include: { addenda: { orderBy: { createdAt: 'asc' } } },
    });
    return rows.map(
      (r): Encounter => ({
        id: r.id,
        patientId: r.patientId,
        practitionerId: r.practitionerId,
        appointmentId: r.appointmentId ?? undefined,
        date: r.occurredAt.toISOString(),
        reason: r.reason ?? undefined,
        note: r.note ?? undefined,
        signedAt: r.signedAt?.toISOString(),
        addenda: r.addenda.map((a) => ({ id: a.id, text: a.text, authorName: a.authorName, createdAt: a.createdAt.toISOString() })),
      }),
    );
  },

  async getPatientMedicalHistory(patientId): Promise<MedicalHistory> {
    const [problems, allergies, medications, vitals, documents, patientRow] = await Promise.all([
      prisma.emrProblem.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' } }),
      prisma.emrAllergy.findMany({ where: { patientId, active: true }, orderBy: { createdAt: 'desc' } }),
      prisma.emrMedication.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' } }),
      prisma.emrVital.findMany({ where: { patientId }, orderBy: { takenAt: 'desc' }, take: 50 }),
      prisma.emrDocument.findMany({ where: { patientId }, orderBy: { createdAt: 'desc' } }),
      prisma.emrPatient.findUnique({ where: { id: patientId }, select: { allergiesConfirmedAt: true } }),
    ]);
    return {
      problems: problems.map((p) => ({ id: p.id, code: p.code ?? undefined, label: p.label, onsetDate: isoDate(p.onsetDate), active: p.active })),
      allergiesConfirmedNone: Boolean(patientRow?.allergiesConfirmedAt) && allergies.length === 0,
      allergies: allergies.map((a) => ({ id: a.id, substance: a.substance, reaction: a.reaction ?? undefined, severity: a.severity ?? undefined })),
      medications: medications.map((m) => ({ id: m.id, name: m.name, dosage: m.dosage ?? undefined, startDate: isoDate(m.startDate), active: m.active })),
      vitals: vitals.map((v) => ({
        date: v.takenAt.toISOString(),
        systolic: v.systolic ?? undefined,
        diastolic: v.diastolic ?? undefined,
        pulse: v.pulse ?? undefined,
        temperatureC: v.temperatureC ?? undefined,
        heightCm: v.heightCm ?? undefined,
        weightKg: v.weightKg ?? undefined,
      })),
      documents: documents.map((d) => ({ id: d.id, title: d.title, category: d.category, date: d.createdAt.toISOString(), downloadable: Boolean(d.storagePath) })),
    };
  },

  async createEncounter(input) {
    const appointment = input.appointmentId
      ? await prisma.emrAppointment.findUnique({ where: { id: input.appointmentId } })
      : null;
    const practitionerId = input.practitionerId ?? appointment?.practitionerId;
    if (!practitionerId) throw new Error('No practitioner to sign this visit under');
    const now = new Date();

    const created = await prisma.$transaction(async (tx) => {
      const encounter = await tx.emrEncounter.create({
        data: {
          patientId: input.patientId,
          practitionerId,
          appointmentId: appointment?.id ?? null,
          occurredAt: appointment?.startAt ?? now,
          reason: input.chiefComplaint.trim() || null,
          note: input.note.trim() || null,
          signedAt: now,
          signedBy: input.signedBy ?? null,
        },
      });
      for (const rx of [input.prescription, ...(input.additionalPrescriptions ?? [])]) {
        if (!rx?.drug) continue;
        await tx.emrMedication.create({
          data: {
            patientId: input.patientId,
            encounterId: encounter.id,
            name: rx.drug,
            dosage: rx.dosage,
            startDate: asDate(clinicDayKey(now)),
            active: true,
          },
        });
      }
      return encounter;
    });
    return { id: created.id };
  },

  async addEncounterAddendum(encounterId, data) {
    const text = data.text.trim();
    if (!text) throw new Error('An addendum cannot be empty');
    const encounter = await prisma.emrEncounter.findUnique({ where: { id: encounterId }, select: { id: true } });
    if (!encounter) throw new Error('Visit not found');
    const row = await prisma.emrEncounterAddendum.create({
      data: { encounterId, authorId: data.authorId, authorName: data.authorName, text },
    });
    return { id: row.id };
  },
};

