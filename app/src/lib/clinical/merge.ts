import { prisma } from '@/lib/db';

export type MergeCounts = { appointments: number; visits: number; problems: number; allergies: number; medications: number; vitals: number; documents: number };

export type MergePreview =
  | { ok: true; target: { id: string; name: string; mrn: number }; source: { id: string; name: string; mrn: number }; counts: MergeCounts }
  | { ok: false; error: 'not_found' | 'same_patient' | 'already_merged' | 'both_have_online_accounts' };

const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`.trim();

/** What merging `source` into `target` would move, and whether it is allowed. */
export async function previewMerge(targetId: string, sourceId: string): Promise<MergePreview> {
  if (targetId === sourceId) return { ok: false, error: 'same_patient' };
  const [target, source] = await Promise.all([
    prisma.emrPatient.findUnique({ where: { id: targetId } }),
    prisma.emrPatient.findUnique({ where: { id: sourceId } }),
  ]);
  if (!target || !source) return { ok: false, error: 'not_found' };
  if (target.mergedIntoId || source.mergedIntoId) return { ok: false, error: 'already_merged' };

  // Two online accounts would have to be merged too — a person's logins aren't ours to combine silently.
  const accounts = await prisma.patientIdentity.count({ where: { openemrPatientUuid: { in: [targetId, sourceId] } } });
  if (accounts > 1) return { ok: false, error: 'both_have_online_accounts' };

  const [appointments, visits, problems, allergies, medications, vitals, documents] = await Promise.all([
    prisma.emrAppointment.count({ where: { patientId: sourceId } }),
    prisma.emrEncounter.count({ where: { patientId: sourceId } }),
    prisma.emrProblem.count({ where: { patientId: sourceId } }),
    prisma.emrAllergy.count({ where: { patientId: sourceId } }),
    prisma.emrMedication.count({ where: { patientId: sourceId } }),
    prisma.emrVital.count({ where: { patientId: sourceId } }),
    prisma.emrDocument.count({ where: { patientId: sourceId } }),
  ]);
  return {
    ok: true,
    target: { id: target.id, name: fullName(target), mrn: target.mrn },
    source: { id: source.id, name: fullName(source), mrn: source.mrn },
    counts: { appointments, visits, problems, allergies, medications, vitals, documents },
  };
}

/**
 * Merge a duplicate record into the one to keep. Everything on the duplicate moves
 * to the kept record; the duplicate stays in the database, marked as merged and
 * hidden from lists, so the merge can be traced. Signed visits are moved with raw
 * SQL — the one sanctioned exception to "visits are never edited" — and the
 * merge is written to the audit log by the caller.
 */
export async function mergePatients(targetId: string, sourceId: string): Promise<MergePreview> {
  const preview = await previewMerge(targetId, sourceId);
  if (!preview.ok) return preview;

  await prisma.$transaction(async (tx) => {
    await tx.emrAppointment.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });
    await tx.$executeRaw`UPDATE \`EmrEncounter\` SET \`patientId\` = ${targetId} WHERE \`patientId\` = ${sourceId}`;
    await tx.emrProblem.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });
    await tx.emrAllergy.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });
    await tx.emrMedication.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });
    await tx.emrVital.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });
    await tx.emrDocument.updateMany({ where: { patientId: sourceId }, data: { patientId: targetId } });

    // The online login (if only the duplicate had one) now points at the kept record.
    await tx.patientIdentity.updateMany({ where: { openemrPatientUuid: sourceId }, data: { openemrPatientUuid: targetId } });

    // Fill gaps on the kept record from the duplicate; never overwrite what it already has.
    const [target, source] = await Promise.all([
      tx.emrPatient.findUniqueOrThrow({ where: { id: targetId } }),
      tx.emrPatient.findUniqueOrThrow({ where: { id: sourceId } }),
    ]);
    await tx.emrPatient.update({
      where: { id: targetId },
      data: {
        mobile: target.mobile || source.mobile,
        email: target.email ?? source.email,
        dateOfBirth: target.dateOfBirth ?? source.dateOfBirth,
        address: target.address ?? source.address,
        sex: target.sex === 'unknown' ? source.sex : target.sex,
      },
    });
    await tx.emrPatient.update({ where: { id: sourceId }, data: { mergedIntoId: targetId } });
  });
  return preview;
}
