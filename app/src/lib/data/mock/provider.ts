import { clinicDayKey } from '@/lib/clinic-time';
import type { DataProvider } from '../provider';
import { getCrossBranchBufferRanges } from '../travel-buffer';
import { listAvailabilityRules } from '../availability-repo';
import { generateSlotsFromBooked } from '../slots';
import { getTimeOffRanges } from '../time-off';
import { applyBookingWindow, applyHeldSlots } from '@/lib/booking/policy-slots';
import { applyExternalBusy } from '@/lib/calendar/busy';
import { prisma } from '@/lib/db';
import { clinicDateTimeToUtc, clinicDayRange, clinicTodayKey } from '@/lib/clinic-time';
import type {
  Appointment,
  AppointmentQuery,
  AppointmentStatus,
  Encounter,
  Facility,
  MedicalHistory,
  Patient,
  Practitioner,
  } from '../types';

/**
 * Mock-mode state.
 *
 * Kept on `globalThis` because Next compiles route handlers and server
 * components into separate bundles, each with its own copy of this module: an
 * appointment pushed by the finalize API route was invisible to the ops
 * calendar page. One process-wide store fixes that, and `hydrate()` rebuilds
 * patients and appointments from the platform DB after a dev-server restart,
 * since BookingHold rows outlive the in-memory roster.
 */
type MockStore = {
  practitioners: Practitioner[];
  facilities: Facility[];
  facilitySequence: number;
  patients: Patient[];
  appointments: Appointment[];
  sequence: number;
  hydrated: Promise<void> | null;
};

const availability: Practitioner['availability'] = [
  { dayOfWeek: 0, startTime: '09:00', endTime: '13:00', slotMinutes: 30 },
  { dayOfWeek: 1, startTime: '15:00', endTime: '19:00', slotMinutes: 30 },
  { dayOfWeek: 2, startTime: '09:00', endTime: '13:00', slotMinutes: 30 },
  { dayOfWeek: 3, startTime: '15:00', endTime: '19:00', slotMinutes: 30 },
  { dayOfWeek: 4, startTime: '09:00', endTime: '13:00', slotMinutes: 30 },
];

const seedPractitioners = (): Practitioner[] => [
  ['mock-practitioner-1', 'Mariam', 'Al-Sabah', 'Obesity & bariatric surgery', 30000],
  ['mock-practitioner-2', 'Omar', 'Haddad', 'Gastroenterology, endoscopy & liver', 25000],
  ['mock-practitioner-3', 'Noor', 'Khalil', 'Clinical nutrition', 18000],
  ['mock-practitioner-4', 'Yousef', 'Rahman', 'Plastic & reconstructive surgery', 30000],
  ['mock-practitioner-5', 'Dana', 'Nasser', 'General & specialist surgery', 25000],
  ['mock-practitioner-6', 'Fahad', 'Saleh', 'Gastroenterology, endoscopy & liver', 25000],
].map(([id, firstName, lastName, specialty, fee]) => ({
  id: String(id),
  firstName: String(firstName),
  lastName: String(lastName),
  title: 'Dr.',
  specialty: String(specialty),
  bio: `Synthetic demonstration profile for ${specialty}.`,
  consultationFeeMinor: Number(fee),
  currency: 'KWD',
  active: true,
  availability: availability.map((rule) => ({ ...rule })),
}));

/**
 * Two synthetic clinic locations so branch selection, filtering and the ops
 * linking screen all behave in mock mode. Ids are numeric strings because
 * Facility ids are numeric.
 */
const seedFacilities = (): Facility[] => [
  { id: '9001', name: 'Hawally branch', address: 'Hawally, Kuwait', active: true },
  { id: '9002', name: 'Jahra branch', address: 'Jahra, Kuwait', active: true },
];

const seedPatients = (): Patient[] => Array.from({ length: 25 }, (_, index) => ({
  id: `mock-patient-${index + 1}`,
  mrn: String(1000 + index),
  firstName: `Patient${index + 1}`,
  lastName: 'Synthetic',
  mobile: `+9655000${String(index).padStart(4, '0')}`,
  dateOfBirth: `${1970 + (index % 30)}-01-15`,
  sex: index % 2 ? 'female' : 'male',
  createdAt: '2026-01-01T08:00:00.000Z',
}));

/**
 * A day of synthetic appointments so the doctor screens — today's schedule and
 * the consultation workspace — have something to show in mock mode. Dated
 * relative to today so they don't age out. Mock-mode only; nothing here reaches
 * the real database.
 */
function seedAppointments(patients: Patient[], practitioners: Practitioner[]): Appointment[] {
  const today = clinicTodayKey();
  const at = (hour: number, minute: number) =>
    clinicDateTimeToUtc(today, `${hour}:${minute}`).toISOString();

  return [
    ['mock-appointment-1', 'mock-patient-1', 'mock-practitioner-2', 9, 'Obesity consult'],
    ['mock-appointment-2', 'mock-patient-2', 'mock-practitioner-2', 10, 'Follow-up'],
    ['mock-appointment-3', 'mock-patient-3', 'mock-practitioner-1', 11, 'Bariatric review'],
  ].map(([id, patientId, practitionerId, hour, reason]) => {
    const patient = patients.find((candidate) => candidate.id === patientId);
    const practitioner = practitioners.find((candidate) => candidate.id === practitionerId);
    return {
      id: String(id),
      patientId: String(patientId),
      patientName: patient ? `${patient.firstName} ${patient.lastName}` : undefined,
      practitionerId: String(practitionerId),
      practitionerName: practitioner
        ? `${practitioner.title} ${practitioner.firstName} ${practitioner.lastName}`
        : undefined,
      start: at(Number(hour), 0),
      end: at(Number(hour), 30),
      status: 'confirmed' as const,
      reason: String(reason),
    };
  });
}

function createStore(): MockStore {
  const practitioners = seedPractitioners();
  const patients = seedPatients();
  return {
    practitioners,
    facilities: seedFacilities(),
    facilitySequence: 9002,
    patients,
    appointments: seedAppointments(patients, practitioners),
    sequence: 100,
    hydrated: null,
  };
}

const globalStore = globalThis as unknown as { __clinicMockStore?: MockStore };
const store: MockStore = (globalStore.__clinicMockStore ??= createStore());
const { practitioners, facilities, patients, appointments } = store;

/** Re-attach DB-backed patients and confirmed bookings once per process. */
function hydrate(): Promise<void> {
  store.hydrated ??= (async () => {
    try {
      const identities = await prisma.patientIdentity.findMany({
        where: { chartPatientId: { startsWith: 'mock-patient-' } },
      });
      for (const identity of identities) {
        if (patients.some((p) => p.id === identity.chartPatientId)) continue;
        patients.push({
          id: identity.chartPatientId!,
          firstName: identity.firstName ?? 'Patient',
          lastName: identity.lastName ?? '',
          mobile: identity.mobile,
          sex: 'unknown',
          createdAt: identity.createdAt.toISOString(),
        } as Patient);
      }
      const holds = await prisma.bookingHold.findMany({
        where: { status: 'confirmed', appointmentId: { startsWith: 'mock-appointment-' } },
      });
      const holdIdentities = new Map(
        (
          await prisma.patientIdentity.findMany({
            where: { id: { in: holds.map((h) => h.patientIdentityId).filter((v): v is string => Boolean(v)) } },
          })
        ).map((i) => [i.id, i]),
      );
      const holdDependents = new Map(
        (
          await prisma.patientDependent.findMany({
            where: { id: { in: holds.map((h) => h.dependentId).filter((v): v is string => Boolean(v)) } },
          })
        ).map((d) => [d.id, d]),
      );
      for (const hold of holds) {
        if (appointments.some((a) => a.id === hold.appointmentId)) continue;
        const dependent = hold.dependentId ? holdDependents.get(hold.dependentId) : undefined;
        const practitioner = practitioners.find((p) => p.id === hold.practitionerId);
        const identity = hold.patientIdentityId ? holdIdentities.get(hold.patientIdentityId) : undefined;
        appointments.push({
          id: hold.appointmentId!,
          patientId: dependent ? (dependent.chartPatientId ?? `dependent-${dependent.id}`) : (identity?.chartPatientId ?? `identity-${hold.patientIdentityId}`),
          patientName: dependent ? `${dependent.firstName} ${dependent.lastName}` : identity ? [identity.firstName, identity.lastName].filter(Boolean).join(' ') : undefined,
          practitionerId: hold.practitionerId,
          practitionerName: practitioner ? `${practitioner.title} ${practitioner.firstName} ${practitioner.lastName}` : undefined,
          start: hold.startAt.toISOString(),
          end: hold.endAt.toISOString(),
          status: 'confirmed',
          reason: hold.reason ?? undefined,
        });
      }
    } catch (error) {
      console.error('[mock] hydration from platform DB failed:', error);
    }
  })();
  return store.hydrated;
}

function clone<T>(value: T): T {
  return structuredClone(value);
}

function medicalHistory(patientId: string): MedicalHistory {
  return {
    problems: [{ label: 'Synthetic follow-up condition', active: true, onsetDate: '2025-10-01' }],
    // A synthetic allergen rather than a "no known allergies" placeholder: an
    // empty list is how "none recorded" is represented, and the safety header
    // treats anything in this array as a genuine alert.
    allergies: [{ substance: 'Synthetic allergen', reaction: 'Demo reaction only' }],
    medications: [{ name: 'Synthetic medication', dosage: 'Demo only', active: true }],
    vitals: [
      {
        date: '2026-07-20T09:00:00.000Z',
        systolic: 118,
        diastolic: 76,
        pulse: 72,
        weightKg: 84,
        heightCm: 172,
      },
    ],
    documents: [{ id: `document-${patientId}`, title: 'Synthetic visit summary', category: 'Visit summary', date: '2026-07-20T10:00:00.000Z' }],
  };
}

export const mockProvider: DataProvider = {
  async getPatients(query = {}) {
    const term = query.query?.trim().toLowerCase();
    let items = term
      ? patients.filter((patient) => `${patient.firstName} ${patient.lastName} ${patient.mobile}`.toLowerCase().includes(term))
      : patients;
    const total = items.length;
    items = items.slice(query.offset ?? 0, (query.offset ?? 0) + (query.limit ?? 50));
    return { items: clone(items), total };
  },
  async getPatientById(id) {
    await hydrate();
    return clone(patients.find((patient) => patient.id === id) ?? null);
  },
  async createPatient(data) {
    // Random rather than sequential: the in-memory roster resets when the dev
    // server restarts, but PatientIdentity rows in the platform DB survive it.
    // A counter would hand out ids already claimed by an earlier session and
    // collide on PatientIdentity.chartPatientId — real ids are UUIDs that
    // never repeat, so mock ids shouldn't either.
    const patient: Patient = {
      ...data,
      id: `mock-patient-${crypto.randomUUID()}`,
      createdAt: new Date().toISOString(),
    };
    patients.push(patient);
    return clone(patient);
  },
  async updatePatient(id, data) {
    const patient = patients.find((p) => p.id === id);
    if (!patient) throw new Error('Patient not found');
    Object.assign(patient, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
    return clone(patient);
  },
  async getPractitioners(query = {}) {
    let items = query.activeOnly === false ? practitioners : practitioners.filter((practitioner) => practitioner.active);
    if (query.specialty) items = items.filter((practitioner) => practitioner.specialty.toLowerCase().includes(query.specialty!.toLowerCase()));
    if (query.query) {
      const term = query.query.toLowerCase();
      items = items.filter((practitioner) => `${practitioner.firstName} ${practitioner.lastName} ${practitioner.specialty}`.toLowerCase().includes(term));
    }
    return clone(items);
  },
  async getPractitionerById(id) {
    return clone(practitioners.find((practitioner) => practitioner.id === id) ?? null);
  },
  async createPractitioner(data) {
    const practitioner: Practitioner = { ...data, id: `mock-practitioner-${++store.sequence}` };
    practitioners.push(practitioner);
    return clone(practitioner);
  },
  async updatePractitioner(id, data) {
    const index = practitioners.findIndex((practitioner) => practitioner.id === id);
    if (index < 0) throw new Error('Practitioner not found');
    practitioners[index] = { ...practitioners[index], ...data };
    return clone(practitioners[index]);
  },
  async setPractitionerActive(id, active) {
    const practitioner = practitioners.find((item) => item.id === id);
    if (!practitioner) throw new Error('Practitioner not found');
    practitioner.active = active;
  },
  async getFacilities() {
    return clone(facilities);
  },
  async getFacilityById(id) {
    return clone(facilities.find((facility) => facility.id === id) ?? null);
  },
  async createFacility(data) {
    const facility: Facility = { id: String(++store.facilitySequence), ...data, active: true };
    facilities.push(facility);
    return clone(facility);
  },
  async getAvailableSlots(practitionerId, from, to, slotMinutes, opts) {
    await hydrate();
    const practitioner = practitioners.find((item) => item.id === practitionerId && item.active);
    if (!practitioner) return [];
    // Same rule source and generator as the database provider, so availability
    // configured in /ops (and by `seed:offerings`) applies in mock mode too.
    const range = clinicDayRange(from, to);
    const [rules, bufferRanges, timeOff] = await Promise.all([
      listAvailabilityRules(practitionerId, opts?.branchId),
      opts?.branchId
        ? getCrossBranchBufferRanges(practitionerId, opts.branchId, range.start, range.end)
        : Promise.resolve([]),
      getTimeOffRanges(practitionerId, from, to),
    ]);
    const booked = appointments
      .filter((a) => a.practitionerId === practitionerId && a.status !== 'cancelled')
      .map((a) => ({ start: Date.parse(a.start), end: Date.parse(a.end) }));
    const generated = generateSlotsFromBooked(practitionerId, rules, from, to, [...booked, ...bufferRanges, ...timeOff], slotMinutes);
    return applyBookingWindow(await applyHeldSlots(await applyExternalBusy(generated, practitionerId)), opts);
  },
  async getAppointments(query: AppointmentQuery = {}) {
    await hydrate();
    let items = appointments;
    if (query.patientId) items = items.filter((item) => item.patientId === query.patientId);
    if (query.practitionerId) items = items.filter((item) => item.practitionerId === query.practitionerId);
    if (query.from) items = items.filter((item) => clinicDayKey(item.start) >= query.from!);
    if (query.to) items = items.filter((item) => clinicDayKey(item.start) <= query.to!);
    if (query.status) items = items.filter((item) => query.status!.includes(item.status));
    return clone(items);
  },
  async getAppointmentById(id) {
    await hydrate();
    return clone(appointments.find((appointment) => appointment.id === id) ?? null);
  },
  async createAppointment(data) {
    await hydrate();
    const practitioner = practitioners.find((item) => item.id === data.practitionerId);
    const patient = patients.find((item) => item.id === data.patientId);
    if (!practitioner || !patient) throw new Error('Patient or practitioner not found');
    const conflict = appointments.some((item) => item.practitionerId === data.practitionerId && item.status !== 'cancelled' && Date.parse(item.start) < Date.parse(data.end) && Date.parse(item.end) > Date.parse(data.start));
    if (conflict) throw new Error('Appointment slot is no longer available');
    // Random for the same reason as patient ids: BookingHold rows persist
    // across a dev-server restart and look appointments up by this id, so a
    // reused one would point an old booking at a new appointment.
    const appointment: Appointment = { ...data, id: `mock-appointment-${crypto.randomUUID()}`, status: data.status ?? 'confirmed', patientName: `${patient.firstName} ${patient.lastName}`, practitionerName: `${practitioner.title} ${practitioner.firstName} ${practitioner.lastName}` };
    appointments.push(appointment);
    return clone(appointment);
  },
  async updateAppointmentStatus(id, status: AppointmentStatus) {
    const appointment = appointments.find((item) => item.id === id);
    if (!appointment) throw new Error('Appointment not found');
    appointment.status = status;
    return clone(appointment);
  },
  async getEncounters(query) {
    const patientId = query.patientId ?? patients[0].id;
    const encounters: Encounter[] = [{ id: `mock-encounter-${patientId}`, patientId, practitionerId: query.practitionerId ?? practitioners[0].id, date: '2026-07-20T10:00:00.000Z', reason: 'Synthetic follow-up', note: 'Synthetic clinical note for demonstration only.' }];
    return clone(encounters);
  },
  async getPatientMedicalHistory(patientId) {
    return clone(medicalHistory(patientId));
  },
  async createEncounter() {
    // Mock mode keeps no chart; the signed note is still in the audit log.
    return { id: `mock-encounter-${crypto.randomUUID()}` };
  },
};
