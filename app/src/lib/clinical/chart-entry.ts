import { prisma } from '@/lib/db';
import type { ChartAdd, ChartChange, ChartVitals } from './chart-entry-core';

const asDate = (v?: string) => (v ? new Date(`${v}T00:00:00.000Z`) : null);

/** Add one item to a patient's chart. Authorisation and logging are the caller's job. */
export async function addChartItem(patientId: string, input: ChartAdd): Promise<string> {
  switch (input.kind) {
    case 'allergy': {
      // A real allergy replaces any earlier "confirmed no known allergies".
      const [row] = await prisma.$transaction([
        prisma.emrAllergy.create({
          data: { patientId, substance: input.substance, reaction: input.reaction ?? null, severity: input.severity ?? null },
        }),
        prisma.emrPatient.update({ where: { id: patientId }, data: { allergiesConfirmedAt: null } }),
      ]);
      return `allergy: ${row.substance}`;
    }
    case 'problem': {
      const row = await prisma.emrProblem.create({
        data: { patientId, label: input.label, code: input.code ?? null, onsetDate: asDate(input.onsetDate) },
      });
      return `problem: ${row.label}`;
    }
    case 'medication': {
      const row = await prisma.emrMedication.create({
        data: { patientId, name: input.name, dosage: input.dosage ?? null, startDate: asDate(input.startDate) },
      });
      return `medication: ${row.name}`;
    }
    case 'confirm_no_allergies': {
      const active = await prisma.emrAllergy.count({ where: { patientId, active: true } });
      if (active > 0) throw new Error('The patient has allergies recorded; remove them first if they were entered in error.');
      await prisma.emrPatient.update({ where: { id: patientId }, data: { allergiesConfirmedAt: new Date() } });
      return 'allergies: confirmed none';
    }
  }
}

export async function addVitals(patientId: string, input: ChartVitals): Promise<string> {
  const { kind: _kind, ...values } = input;
  await prisma.emrVital.create({ data: { patientId, takenAt: new Date(), ...values } });
  return 'vitals';
}

/** Resolve, stop, reactivate or remove an item that belongs to this patient. Returns what changed, or null. */
export async function changeChartItem(patientId: string, change: ChartChange): Promise<string | null> {
  const { kind, itemId, action } = change;
  if (kind === 'allergy' && action === 'remove') {
    const r = await prisma.emrAllergy.updateMany({ where: { id: itemId, patientId }, data: { active: false } });
    return r.count ? 'allergy removed (entered in error)' : null;
  }
  if (kind === 'problem' && (action === 'resolve' || action === 'reactivate')) {
    const r = await prisma.emrProblem.updateMany({ where: { id: itemId, patientId }, data: { active: action === 'reactivate' } });
    return r.count ? `problem ${action === 'resolve' ? 'resolved' : 'reactivated'}` : null;
  }
  if (kind === 'medication' && (action === 'stop' || action === 'reactivate')) {
    const r = await prisma.emrMedication.updateMany({ where: { id: itemId, patientId }, data: { active: action === 'reactivate' } });
    return r.count ? `medication ${action === 'stop' ? 'stopped' : 'restarted'}` : null;
  }
  return null;
}
