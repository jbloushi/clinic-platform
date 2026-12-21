import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { prisma } from '@/lib/db';
import { addChartItem, addVitals, changeChartItem } from '@/lib/clinical/chart-entry';

/** Allergies, problems, medications and vitals can be entered, changed and are scoped to their patient. */

let patientId: string;
let otherId: string;
const mrnBase = 900000 + Math.floor(Math.random() * 90000);

beforeAll(async () => {
  patientId = (await prisma.emrPatient.create({ data: { mrn: mrnBase, firstName: 'Chart', lastName: 'Entry' } })).id;
  otherId = (await prisma.emrPatient.create({ data: { mrn: mrnBase + 1, firstName: 'Other', lastName: 'Person' } })).id;
});

afterAll(async () => {
  await prisma.emrPatient.deleteMany({ where: { id: { in: [patientId, otherId] } } });
});

describe('chart entry', () => {
  it('confirms no known allergies, and a real allergy replaces that', async () => {
    await addChartItem(patientId, { kind: 'confirm_no_allergies' });
    expect((await prisma.emrPatient.findUniqueOrThrow({ where: { id: patientId } })).allergiesConfirmedAt).not.toBeNull();

    await addChartItem(patientId, { kind: 'allergy', substance: 'Penicillin', reaction: 'Rash', severity: 'severe' });
    expect((await prisma.emrPatient.findUniqueOrThrow({ where: { id: patientId } })).allergiesConfirmedAt).toBeNull();
    // With an allergy on the chart, "no known allergies" cannot be confirmed.
    await expect(addChartItem(patientId, { kind: 'confirm_no_allergies' })).rejects.toThrow(/allergies recorded/);
  });

  it('removes an allergy entered in error without deleting its history', async () => {
    const row = await prisma.emrAllergy.findFirstOrThrow({ where: { patientId, substance: 'Penicillin' } });
    expect(await changeChartItem(patientId, { kind: 'allergy', itemId: row.id, action: 'remove' })).toMatch(/removed/);
    expect((await prisma.emrAllergy.findUniqueOrThrow({ where: { id: row.id } })).active).toBe(false);
  });

  it('records problems and medications and can resolve or stop them', async () => {
    await addChartItem(patientId, { kind: 'problem', label: 'Hypertension', code: 'I10', onsetDate: '2021-05-01' });
    await addChartItem(patientId, { kind: 'medication', name: 'Amlodipine', dosage: '5 mg daily', startDate: '2021-05-02' });
    const problem = await prisma.emrProblem.findFirstOrThrow({ where: { patientId } });
    const med = await prisma.emrMedication.findFirstOrThrow({ where: { patientId } });
    expect(problem.onsetDate?.toISOString().slice(0, 10)).toBe('2021-05-01');

    expect(await changeChartItem(patientId, { kind: 'problem', itemId: problem.id, action: 'resolve' })).toMatch(/resolved/);
    expect(await changeChartItem(patientId, { kind: 'medication', itemId: med.id, action: 'stop' })).toMatch(/stopped/);
    expect((await prisma.emrProblem.findUniqueOrThrow({ where: { id: problem.id } })).active).toBe(false);
    expect((await prisma.emrMedication.findUniqueOrThrow({ where: { id: med.id } })).active).toBe(false);
  });

  it("will not change another patient's item", async () => {
    const med = await prisma.emrMedication.findFirstOrThrow({ where: { patientId } });
    expect(await changeChartItem(otherId, { kind: 'medication', itemId: med.id, action: 'reactivate' })).toBeNull();
    expect((await prisma.emrMedication.findUniqueOrThrow({ where: { id: med.id } })).active).toBe(false);
  });

  it('stores vitals with the time taken', async () => {
    await addVitals(patientId, { kind: 'vitals', systolic: 128, diastolic: 82, pulse: 70, weightKg: 91.2, heightCm: 178 });
    const v = await prisma.emrVital.findFirstOrThrow({ where: { patientId } });
    expect(v).toMatchObject({ systolic: 128, diastolic: 82, pulse: 70, weightKg: 91.2, heightCm: 178 });
    expect(Date.now() - v.takenAt.getTime()).toBeLessThan(60_000);
  });
});
