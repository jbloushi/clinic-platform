/**
 * Demo clinic records for DATA_PROVIDER=database: the two branches' facilities,
 * the six demo doctors, sample patients, today's appointments and a little
 * chart history. Idempotent — safe to run again; it only adds what is missing.
 *
 *   npm run seed:clinic
 *
 * Demo data only: never run this against a clinic's real records.
 */
import { PrismaClient } from '@prisma/client';
import { clinicDateTimeToUtc, clinicTodayKey } from '../src/lib/clinic-time';

const prisma = new PrismaClient();

const FACILITIES = [
  { name: 'Hawally branch', address: 'Hawally, Kuwait' },
  { name: 'Jahra branch', address: 'Jahra, Kuwait' },
];

const DOCTORS = [
  ['Mariam', 'Al-Sabah', 'Obesity & bariatric surgery'],
  ['Omar', 'Haddad', 'Gastroenterology, endoscopy & liver'],
  ['Noor', 'Khalil', 'Clinical nutrition'],
  ['Yousef', 'Rahman', 'Plastic & reconstructive surgery'],
  ['Dana', 'Nasser', 'General & specialist surgery'],
  ['Fahad', 'Saleh', 'Gastroenterology, endoscopy & liver'],
] as const;

const PATIENTS = [
  ['Abdullah', 'Al-Mutairi', '+96550010001', '1985-03-12', 'male'],
  ['Fatima', 'Al-Ajmi', '+96550010002', '1992-07-30', 'female'],
  ['Khaled', 'Al-Rashidi', '+96550010003', '1978-11-02', 'male'],
  ['Sara', 'Al-Enezi', '+96550010004', '1996-01-21', 'female'],
  ['Yaqoub', 'Al-Hajeri', '+96550010005', '1969-09-09', 'male'],
  ['Hessa', 'Al-Dosari', '+96550010006', '2001-05-17', 'female'],
] as const;

async function nextMrn(): Promise<number> {
  const top = await prisma.emrPatient.aggregate({ _max: { mrn: true } });
  return (top._max.mrn ?? 1000) + 1;
}

async function main() {
  for (const f of FACILITIES) {
    if (!(await prisma.emrFacility.findFirst({ where: { name: f.name } }))) await prisma.emrFacility.create({ data: f });
  }

  const doctorIds = new Map<string, string>();
  for (const [firstName, lastName, specialty] of DOCTORS) {
    const existing = await prisma.emrPractitioner.findFirst({ where: { firstName, lastName } });
    const row =
      existing ??
      (await prisma.emrPractitioner.create({
        data: { firstName, lastName, specialty, title: 'Dr.', role: 'doctor', bio: `Demonstration profile for ${specialty}.` },
      }));
    doctorIds.set(lastName, row.id);
  }

  const patientIds: string[] = [];
  for (const [firstName, lastName, mobile, dob, sex] of PATIENTS) {
    const existing = await prisma.emrPatient.findFirst({ where: { firstName, lastName } });
    const row =
      existing ??
      (await prisma.emrPatient.create({
        data: { mrn: await nextMrn(), firstName, lastName, mobile, dateOfBirth: new Date(`${dob}T00:00:00.000Z`), sex },
      }));
    patientIds.push(row.id);
  }

  // The demo doctor login (doctor@clinic.local) is Omar Haddad.
  await prisma.staffUser.updateMany({ where: { email: 'doctor@clinic.local' }, data: { practitionerId: doctorIds.get('Haddad') } });

  // A morning of appointments today, so the doctor screens have something to show.
  const today = clinicTodayKey();
  const at = (h: number, m = 0) => clinicDateTimeToUtc(today, `${h}:${String(m).padStart(2, '0')}`);
  const hawally = await prisma.emrFacility.findFirst({ where: { name: 'Hawally branch' } });
  const todays: [number, string, string, string][] = [
    [9, 'Haddad', patientIds[0], 'Reflux follow-up'],
    [10, 'Haddad', patientIds[1], 'Endoscopy review'],
    [11, 'Al-Sabah', patientIds[2], 'Bariatric review'],
  ];
  for (const [hour, doctor, patientId, reason] of todays) {
    const practitionerId = doctorIds.get(doctor)!;
    const startAt = at(hour);
    if (await prisma.emrAppointment.findFirst({ where: { practitionerId, startAt } })) continue;
    await prisma.emrAppointment.create({
      data: { patientId, practitionerId, facilityId: hawally?.id, startAt, endAt: at(hour, 30), status: 'confirmed', reason },
    });
  }

  // A little chart history on the first patient.
  const first = patientIds[0];
  if ((await prisma.emrProblem.count({ where: { patientId: first } })) === 0) {
    await prisma.emrProblem.create({ data: { patientId: first, label: 'Gastro-oesophageal reflux', onsetDate: new Date('2025-10-01T00:00:00.000Z') } });
    await prisma.emrAllergy.create({ data: { patientId: first, substance: 'Penicillin', reaction: 'Rash', severity: 'moderate' } });
    await prisma.emrMedication.create({ data: { patientId: first, name: 'Omeprazole', dosage: '20 mg once daily', startDate: new Date('2025-10-05T00:00:00.000Z') } });
    await prisma.emrVital.create({ data: { patientId: first, takenAt: new Date(), systolic: 124, diastolic: 80, pulse: 74, weightKg: 88, heightCm: 176 } });
  }

  console.log(
    `Clinic seed done: ${await prisma.emrFacility.count()} facilities, ${await prisma.emrPractitioner.count()} doctors, ${await prisma.emrPatient.count()} patients.`,
  );
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
