import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { databaseProvider as dp } from '@/lib/data/database/provider';

/**
 * The database-backed clinic records provider against the real local MySQL.
 * Everything it creates carries a unique tag and is removed afterwards.
 */
const tag = `dbp-${Date.now()}`;
const created = { patients: [] as string[], practitioners: [] as string[] };

const at = (hour: number) => new Date(Date.UTC(2030, 5, 3, hour, 0, 0)).toISOString();

let practitionerId: string;
let patientId: string;

beforeAll(async () => {
  const practitioner = await dp.createPractitioner({
    firstName: tag,
    lastName: 'Doctor',
    title: 'Dr.',
    specialty: 'Testing',
    consultationFeeMinor: 0,
    currency: 'KWD',
    active: true,
    availability: [],
  });
  practitionerId = practitioner.id;
  created.practitioners.push(practitionerId);
  const patient = await dp.createPatient({ firstName: tag, lastName: 'Patient', mobile: '+96550099999', sex: 'female', dateOfBirth: '1990-04-05' });
  patientId = patient.id;
  created.patients.push(patientId);
});

afterAll(async () => {
  // Visits can't be deleted through the app (by design), so the test cleans up with raw SQL.
  const ids = created.patients.length ? created.patients : ['none'];
  const marks = ids.map(() => '?').join(',');
  await prisma.$executeRawUnsafe(`DELETE a FROM EmrEncounterAddendum a JOIN EmrEncounter e ON e.id = a.encounterId WHERE e.patientId IN (${marks})`, ...ids);
  await prisma.$executeRawUnsafe(`DELETE FROM EmrEncounter WHERE patientId IN (${marks})`, ...ids);
  await prisma.$executeRawUnsafe(`DELETE FROM EmrMedication WHERE patientId IN (${marks})`, ...ids);
  await prisma.emrAppointment.deleteMany({ where: { patientId: { in: created.patients } } });
  await prisma.emrPatient.deleteMany({ where: { id: { in: created.patients } } });
  await prisma.emrPractitioner.deleteMany({ where: { id: { in: created.practitioners } } });
  await prisma.$disconnect();
});

describe('database provider — patients', () => {
  it('stores and reads a patient back, with an incrementing record number', async () => {
    const found = await dp.getPatientById(patientId);
    expect(found).toMatchObject({ firstName: tag, lastName: 'Patient', mobile: '+96550099999', dateOfBirth: '1990-04-05', sex: 'female' });
    const second = await dp.createPatient({ firstName: tag, lastName: 'Second', mobile: '', sex: 'unknown' });
    created.patients.push(second.id);
    expect(Number(second.openemrPid)).toBeGreaterThan(Number(found!.openemrPid));
  });

  it('finds patients by name, full name, mobile and record number', async () => {
    const found = await dp.getPatientById(patientId);
    for (const q of [tag, `${tag} Patient`, '+96550099999', found!.openemrPid!]) {
      const result = await dp.getPatients({ query: q });
      expect(result.items.some((p) => p.id === patientId), `query ${q}`).toBe(true);
    }
  });
});

describe('database provider — appointments', () => {
  it('refuses an overlapping booking and frees the time once it is cancelled', async () => {
    const first = await dp.createAppointment({ patientId, practitionerId, start: at(9), end: at(10), reason: 'first' });
    expect(first).toMatchObject({ status: 'confirmed', patientName: `${tag} Patient` });
    await expect(dp.createAppointment({ patientId, practitionerId, start: at(9), end: at(10) })).rejects.toThrow(/no longer available/);
    await expect(dp.createAppointment({ patientId, practitionerId, start: new Date(Date.parse(at(9)) + 30 * 60_000).toISOString(), end: at(11) })).rejects.toThrow(/no longer available/);

    await dp.updateAppointmentStatus(first.id, 'cancelled');
    const again = await dp.createAppointment({ patientId, practitionerId, start: at(9), end: at(10) });
    expect(again.id).not.toBe(first.id);
  });

  it('lists appointments by day and status', async () => {
    const day = await dp.getAppointments({ practitionerId, from: '2030-06-03', to: '2030-06-03' });
    expect(day.length).toBeGreaterThanOrEqual(1);
    const cancelled = await dp.getAppointments({ practitionerId, status: ['cancelled'] });
    expect(cancelled.every((a) => a.status === 'cancelled')).toBe(true);
    expect(await dp.getAppointments({ practitionerId, from: '2030-06-04', to: '2030-06-04' })).toHaveLength(0);
  });
});

describe('database provider — clinical record', () => {
  it('signing a visit saves it signed, adds the prescription, and reads back in the chart', async () => {
    const appointment = (await dp.getAppointments({ practitionerId, status: ['confirmed'] }))[0];
    const { id } = await dp.createEncounter({
      patientId,
      appointmentId: appointment.id, // practitioner comes from the appointment
      chiefComplaint: 'Cough',
      note: 'S: dry cough 3 days. P: fluids.',
      prescription: { drug: 'Honey syrup', dosage: '5 ml tds' },
      signedBy: 'staff:test',
    });

    const row = await prisma.emrEncounter.findUnique({ where: { id } });
    expect(row?.signedAt).not.toBeNull();
    expect(row?.practitionerId).toBe(practitionerId);

    const encounters = await dp.getEncounters({ patientId });
    expect(encounters[0]).toMatchObject({ id, reason: 'Cough', note: 'S: dry cough 3 days. P: fluids.' });

    const history = await dp.getPatientMedicalHistory(patientId);
    expect(history.medications).toContainEqual(expect.objectContaining({ name: 'Honey syrup', dosage: '5 ml tds', active: true }));
  });

  it('refuses a visit with nobody to sign it under', async () => {
    await expect(dp.createEncounter({ patientId, chiefComplaint: 'x', note: 'y' })).rejects.toThrow(/practitioner/i);
  });

  it('a signed visit cannot be edited or deleted, only added to with an addendum', async () => {
    const [visit] = await dp.getEncounters({ patientId });
    await expect(prisma.emrEncounter.update({ where: { id: visit.id }, data: { note: 'rewritten' } })).rejects.toThrow(/addendum/i);
    await expect(prisma.emrEncounter.delete({ where: { id: visit.id } })).rejects.toThrow(/addendum/i);

    await dp.addEncounterAddendum!(visit.id, { text: 'Patient called: cough settled.', authorId: 'staff-1', authorName: 'Dr Test' });
    await expect(dp.addEncounterAddendum!(visit.id, { text: '  ', authorId: 'staff-1', authorName: 'Dr Test' })).rejects.toThrow(/empty/);

    const [after] = await dp.getEncounters({ patientId });
    expect(after.note).toBe('S: dry cough 3 days. P: fluids.'); // untouched
    expect(after.addenda).toEqual([expect.objectContaining({ text: 'Patient called: cough settled.', authorName: 'Dr Test' })]);
  });
});
