import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

const storage = vi.hoisted(() => {
  const dir = require('node:path').join(require('node:os').tmpdir(), `clinic-docs-${Date.now()}`);
  process.env.DOCUMENT_STORAGE_DIR = dir;
  process.env.DATA_PROVIDER = 'database'; // the export reads through whichever provider is active
  return dir;
});

import { existsSync } from 'node:fs';
import { prisma } from '@/lib/db';
import { databaseProvider as dp } from '@/lib/data/database/provider';
import { readDocumentFile, saveDocument } from '@/lib/clinical/documents';
import { mergePatients, previewMerge } from '@/lib/clinical/merge';
import { buildRecordExport } from '@/lib/clinical/export';

const tag = `chart-${Date.now()}`;
const patients: string[] = [];
let practitionerId: string;
let keep: string;
let dupe: string;

const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0x0a]);

beforeAll(async () => {
  practitionerId = (
    await dp.createPractitioner({ firstName: tag, lastName: 'Doc', title: 'Dr.', specialty: 'T', consultationFeeMinor: 0, currency: 'KWD', active: true, availability: [] })
  ).id;
  keep = (await dp.createPatient({ firstName: tag, lastName: 'Keep', mobile: '', sex: 'unknown' })).id;
  dupe = (await dp.createPatient({ firstName: tag, lastName: 'Dupe', mobile: '+96550077777', sex: 'male', dateOfBirth: '1980-02-02' })).id;
  patients.push(keep, dupe);
});

afterAll(async () => {
  const ids = patients;
  const marks = ids.map(() => '?').join(',');
  await prisma.$executeRawUnsafe(`DELETE FROM EmrEncounter WHERE patientId IN (${marks})`, ...ids);
  await prisma.emrDocument.deleteMany({ where: { patientId: { in: ids } } });
  await prisma.emrMedication.deleteMany({ where: { patientId: { in: ids } } });
  await prisma.emrAppointment.deleteMany({ where: { patientId: { in: ids } } });
  await prisma.patientIdentity.deleteMany({ where: { mobile: { startsWith: '+9655007' } } });
  await prisma.emrPatient.deleteMany({ where: { id: { in: ids } } });
  await prisma.emrPractitioner.deleteMany({ where: { id: practitionerId } });
  await prisma.$disconnect();
});

describe('chart documents', () => {
  it('stores a PDF, reads it back, and records its details', async () => {
    const saved = await saveDocument({ patientId: keep, bytes: PDF, originalName: 'report.pdf', title: 'Report', category: 'Lab result', uploadedBy: 's1' });
    expect(saved.ok).toBe(true);
    if (!saved.ok) return;
    const row = await prisma.emrDocument.findUniqueOrThrow({ where: { id: saved.id } });
    expect(row).toMatchObject({ mimeType: 'application/pdf', sizeBytes: PDF.length, category: 'Lab result' });
    expect(row.sha256).toHaveLength(64);
    expect(existsSync(storage)).toBe(true);
    expect((await readDocumentFile(row.storagePath))?.length).toBe(PDF.length);
    expect((await dp.getPatientMedicalHistory(keep)).documents[0]).toMatchObject({ title: 'Report', downloadable: true });
  });

  it('rejects empty, oversized and wrong-type files, whatever the name says', async () => {
    const base = { patientId: keep, originalName: 'x.pdf', title: '', category: '', uploadedBy: 's1' };
    expect(await saveDocument({ ...base, bytes: new Uint8Array() })).toEqual({ ok: false, error: 'empty' });
    expect(await saveDocument({ ...base, bytes: new TextEncoder().encode('<script>alert(1)</script>') })).toEqual({ ok: false, error: 'unsupported_type' });
    expect(await saveDocument({ ...base, bytes: new Uint8Array(10 * 1024 * 1024 + 1).fill(0x25) })).toEqual({ ok: false, error: 'too_large' });
    expect(await saveDocument({ ...base, patientId: 'nobody', bytes: PDF })).toEqual({ ok: false, error: 'patient_not_found' });
  });

  it('never reads a path that is not one of our generated names', async () => {
    expect(await readDocumentFile('../../etc/passwd')).toBeNull();
    expect(await readDocumentFile(null)).toBeNull();
  });
});

describe('patient merge', () => {
  it('moves the duplicate\'s record onto the kept one, hides it, and fills blanks', async () => {
    const start = new Date(Date.UTC(2031, 0, 5, 9)).toISOString();
    const appt = await dp.createAppointment({ patientId: dupe, practitionerId, start, end: new Date(Date.parse(start) + 30 * 60_000).toISOString(), reason: 'old' });
    await dp.createEncounter({ patientId: dupe, appointmentId: appt.id, chiefComplaint: 'Pain', note: 'n', prescription: { drug: 'Paracetamol' } });
    await prisma.patientIdentity.create({ data: { mobile: '+96550077777', openemrPatientUuid: dupe } });

    const preview = await previewMerge(keep, dupe);
    expect(preview).toMatchObject({ ok: true, counts: { appointments: 1, visits: 1, medications: 1 } });

    expect((await mergePatients(keep, dupe)).ok).toBe(true);

    expect((await dp.getAppointments({ patientId: keep })).map((a) => a.id)).toContain(appt.id);
    expect((await dp.getEncounters({ patientId: keep }))[0]).toMatchObject({ reason: 'Pain', note: 'n' });
    expect((await dp.getPatientMedicalHistory(keep)).medications.map((m) => m.name)).toContain('Paracetamol');
    expect(await dp.getEncounters({ patientId: dupe })).toHaveLength(0);

    const kept = await dp.getPatientById(keep);
    expect(kept).toMatchObject({ mobile: '+96550077777', dateOfBirth: '1980-02-02', sex: 'male' });
    expect((await prisma.patientIdentity.findUniqueOrThrow({ where: { mobile: '+96550077777' } })).openemrPatientUuid).toBe(keep);
    expect((await dp.getPatients({ query: tag })).items.map((p) => p.id)).toEqual([keep]);
  });

  it('refuses to merge twice, into itself, or when both have online accounts', async () => {
    expect(await previewMerge(keep, dupe)).toEqual({ ok: false, error: 'already_merged' });
    expect(await previewMerge(keep, keep)).toEqual({ ok: false, error: 'same_patient' });
    const a = (await dp.createPatient({ firstName: tag, lastName: 'A', mobile: '', sex: 'unknown' })).id;
    const b = (await dp.createPatient({ firstName: tag, lastName: 'B', mobile: '', sex: 'unknown' })).id;
    patients.push(a, b);
    await prisma.patientIdentity.createMany({ data: [{ mobile: '+96550077701', openemrPatientUuid: a }, { mobile: '+96550077702', openemrPatientUuid: b }] });
    expect(await previewMerge(a, b)).toEqual({ ok: false, error: 'both_have_online_accounts' });
  });
});

describe('record export', () => {
  it('includes demographics, visits, medications and document metadata', async () => {
    const data = await buildRecordExport(keep);
    expect(data).toMatchObject({ format: 'clinic-record-export/1', patient: { id: keep } });
    expect(data!.visits.length).toBe(1);
    expect(data!.documents.map((d) => d.title)).toContain('Report');
    expect(await buildRecordExport('missing')).toBeNull();
  });
});
