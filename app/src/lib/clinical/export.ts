import { getDataProvider } from '@/lib/data';

/** A patient's whole chart as a plain JSON document — for a patient's own copy or a transfer to another clinic. */
export async function buildRecordExport(patientId: string) {
  const dp = getDataProvider();
  const patient = await dp.getPatientById(patientId);
  if (!patient) return null;
  const [appointments, encounters, history] = await Promise.all([
    dp.getAppointments({ patientId }),
    dp.getEncounters({ patientId }),
    dp.getPatientMedicalHistory(patientId),
  ]);
  return {
    exportedAt: new Date().toISOString(),
    format: 'clinic-record-export/1',
    patient,
    appointments,
    visits: encounters,
    problems: history.problems,
    allergies: history.allergies,
    medications: history.medications,
    vitals: history.vitals,
    // Metadata only; the files themselves are downloaded one by one from the chart.
    documents: history.documents.map(({ id, title, category, date }) => ({ id, title, category, date })),
  };
}

export function exportResponse(data: object, filenameStem: string) {
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${filenameStem}.json"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
