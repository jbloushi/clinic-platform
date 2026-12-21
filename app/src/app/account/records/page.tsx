import Link from 'next/link';
import { MedicalTimeline, type MedicalTimelineEntry } from '@/components/domain/medical-timeline';
import { EmptyState } from '@/components/domain/states';
import { Button } from '@/components/ui/button';
import { requirePatient } from '@/lib/auth/guards';
import { getDataProvider } from '@/lib/data';
import { cn } from '@/lib/utils';
import { getT } from '@/lib/i18n/server';
import { doctorFullName } from '@/lib/specialist-meta';
import type { MedicalHistory, Practitioner } from '@/lib/data/types';

export const dynamic = 'force-dynamic';

const TABS = [
  { key: 'visits', label: 'records.tab.visits' },
  { key: 'prescriptions', label: 'records.tab.prescriptions' },
  { key: 'results', label: 'records.tab.results' },
  { key: 'documents', label: 'records.tab.documents' },
] as const;

type Tab = (typeof TABS)[number]['key'];

/** Document categories that read as a clinical result rather than paperwork. */
const RESULT_CATEGORIES = ['lab', 'labs', 'result', 'results', 'imaging', 'radiology', 'pathology'];

function isResultCategory(category: string): boolean {
  const value = category.trim().toLowerCase();
  return RESULT_CATEGORIES.some((candidate) => value.includes(candidate));
}

const EMPTY_HISTORY: MedicalHistory = {
  problems: [],
  allergies: [],
  medications: [],
  vitals: [],
  documents: [],
};

export default async function MyRecordsPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const { t, locale } = await getT();
  const { tab: tabParam } = await searchParams;
  const tab: Tab = (TABS.find((x) => x.key === tabParam)?.key ?? 'visits') as Tab;

  const patient = await requirePatient();

  if (!patient.openemrPatientUuid) {
    return (
      <div>
        <RecordsHeading title={t('records.title')} />
        <div className="mt-4 rounded-card border bg-surface">
          <EmptyState
            title={t('records.startsTitle')}
            description={t('records.startsDesc')}
            action={
              <Button asChild className="rounded-control">
                <Link href="/doctors">{t('records.bookFirst')}</Link>
              </Button>
            }
          />
        </div>
      </div>
    );
  }

  const dp = getDataProvider();
  const [history, encounters] = await Promise.all([
    dp.getPatientMedicalHistory(patient.openemrPatientUuid).catch(() => EMPTY_HISTORY),
    dp.getEncounters({ patientId: patient.openemrPatientUuid }).catch(() => []),
  ]);

  const practitionerIds = Array.from(new Set(encounters.map((e) => e.practitionerId).filter(Boolean)));
  const practitioners = await Promise.all(
    practitionerIds.map((id) => dp.getPractitionerById(id).catch(() => null)),
  );
  const practitionerMap = new Map<string, Practitioner>(
    practitioners.filter((p): p is Practitioner => Boolean(p)).map((p) => [p.id, p]),
  );

  function practitionerName(id: string): string | undefined {
    const practitioner = practitionerMap.get(id);
    return practitioner ? doctorFullName(practitioner, locale) : undefined;
  }

  // Visits: date, reason and who the patient saw. The encounter note is
  // deliberately excluded — it's the clinician's working record, not a
  // patient-facing summary.
  const visitEntries: MedicalTimelineEntry[] = encounters
    .slice()
    .sort((a, b) => b.date.localeCompare(a.date))
    .map((encounter) => ({
      id: `visit-${encounter.id}`,
      kind: 'visit',
      date: encounter.date,
      title: encounter.reason?.trim() || t('records.clinicVisit'),
      provider: practitionerName(encounter.practitionerId),
    }));

  const prescriptionEntries: MedicalTimelineEntry[] = history.medications
    .slice()
    .sort((a, b) => (b.startDate ?? '').localeCompare(a.startDate ?? ''))
    .map((medication, index) => ({
      id: `medication-${index}`,
      kind: 'prescription',
      date: medication.startDate,
      title: medication.name,
      lines: medication.dosage ? [medication.dosage] : undefined,
      badge: medication.active
        ? { label: t('records.current'), tone: 'teal' }
        : { label: t('records.past'), tone: 'neutral' },
    }));

  const documents = history.documents.slice().sort((a, b) => b.date.localeCompare(a.date));

  const resultEntries: MedicalTimelineEntry[] = documents
    .filter((document) => isResultCategory(document.category))
    .map((document) => ({
      id: `result-${document.id}`,
      kind: 'result',
      date: document.date,
      title: document.title,
      badge: { label: t('records.resultReady'), tone: 'teal' },
    }));

  const documentEntries: MedicalTimelineEntry[] = documents
    .filter((document) => !isResultCategory(document.category))
    .map((document) => ({
      id: `document-${document.id}`,
      kind: 'document',
      date: document.date,
      title: document.title,
      provider: document.category,
      ...(document.downloadable ? { actionHref: `/api/documents/${document.id}`, actionLabel: t('records.download') } : {}),
    }));

  const active = {
    visits: {
      entries: visitEntries,
      emptyTitle: t('records.noVisits'),
      emptyDescription: t('records.noVisitsDesc'),
    },
    prescriptions: {
      entries: prescriptionEntries,
      emptyTitle: t('records.noRx'),
      emptyDescription: t('records.noRxDesc'),
    },
    results: {
      entries: resultEntries,
      emptyTitle: t('records.noResults'),
      emptyDescription: t('records.noResultsDesc'),
    },
    documents: {
      entries: documentEntries,
      emptyTitle: t('records.noDocs'),
      emptyDescription: t('records.noDocsDesc'),
    },
  }[tab];

  return (
    <div>
      <RecordsHeading title={t('records.title')} />

      <nav className="rail mt-3.5 border-b" aria-label={t('records.aria')}>
        {TABS.map((item) => (
          <Link
            key={item.key}
            href={`/account/records?tab=${item.key}`}
            aria-current={tab === item.key ? 'page' : undefined}
            className={cn(
              'min-h-[44px] shrink-0 whitespace-nowrap border-b-2 pb-3 pt-2 text-[13.5px] transition-colors',
              tab === item.key
                ? 'border-primary font-semibold text-primary'
                : 'border-transparent font-medium text-muted-foreground hover:text-foreground',
            )}
          >
            {t(item.label)}
          </Link>
        ))}
      </nav>

      <div className="mt-4">
        <MedicalTimeline
          entries={active.entries}
          emptyTitle={active.emptyTitle}
          emptyDescription={active.emptyDescription}
          locale={locale}
        />
      </div>

      <p className="mt-4 text-[12.5px]">
        <a href="/api/account/export" className="-my-3 inline-flex min-h-11 items-center font-semibold text-primary hover:underline">{t('records.export')}</a>
      </p>

      <p className="mt-6 text-[11.5px] leading-relaxed text-muted-foreground">
        {t('records.readOnly')}
      </p>
    </div>
  );
}

function RecordsHeading({ title }: { title: string }) {
  return <h1 className="font-editorial text-[22px] font-semibold">{title}</h1>;
}
